//! 每日维护轮询器：自动备份与回收站清理从「仅启动时执行一次」升级为
//! 「每日本地日期一次」。长驻应用跨天运行时也能完成当日备份与清理；
//! 启动时的首次执行保留（相当于当日的第一轮触发）。

use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::backup;
use crate::db::settings_repository::SettingsRepository;
use crate::db::task_repository::TaskRepository;
use crate::db::Database;

/// 本地日期键：与备份文件名内嵌的 `%Y%m%d` 同口径。
fn local_date_key() -> String {
    thread_local! {
        static NOW: chrono::DateTime<chrono::Local> = chrono::Local::now();
    }
    NOW.with(|now| now.format("%Y%m%d").to_string())
}

/// 备份决策：当日未做过且（今天没有备份文件 → 需要补；手动备份算数）。
fn should_run_backup(today: &str, last_done: Option<&str>, latest_backup_date: Option<&str>) -> bool {
    if last_done == Some(today) {
        return false;
    }
    latest_backup_date != Some(today)
}

/// 清理决策：配置了保留天数且当日未做过。清理幂等，当天重复执行只会空查。
fn should_run_cleanup(today: &str, last_done: Option<&str>, retention_days: Option<i64>) -> bool {
    retention_days.is_some() && last_done != Some(today)
}

pub fn start_maintenance_poller(app_handle: AppHandle) {
    // 移动端不启动轮询线程（后台会被系统冻结），依赖启动补扫。
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    spawn_daily_poller(app_handle);
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn spawn_daily_poller(app_handle: AppHandle) {
    thread::spawn(move || {
        let mut last_backup_date: Option<String> = None;
        let mut last_cleanup_date: Option<String> = None;
        loop {
            run_once(
                &app_handle,
                &mut last_backup_date,
                &mut last_cleanup_date,
            );
            thread::sleep(Duration::from_secs(60));
        }
    });
}

/// 单轮维护：按当日记账执行备份与清理。设置每轮重读，开关中途切换即时生效。
fn run_once(
    app: &AppHandle,
    last_backup_date: &mut Option<String>,
    last_cleanup_date: &mut Option<String>,
) {
    let today = local_date_key();

    let enabled = {
        let database = app.state::<Database>();
        SettingsRepository::new(&database)
            .get("autoBackup")
            .ok()
            .flatten()
            .map(|setting| setting.value == "true")
            .unwrap_or(false)
    };
    if enabled {
        let latest = latest_backup_date(app);
        if should_run_backup(&today, last_backup_date.as_deref(), latest.as_deref()) {
            let database = app.state::<Database>();
            match backup::backup_database(app, &database) {
                Ok(_) => *last_backup_date = Some(today.clone()),
                Err(error) => {
                    eprintln!("scheduled backup failed: {error}");
                    // 失败不记账，下轮重试。
                }
            }
        } else {
            // 今天已有备份（含手动），记账后不再补做。
            *last_backup_date = Some(today.clone());
        }
    }
    // 未启用时不记账：开关中途打开后当轮即生效。

    let retention_days = {
        let database = app.state::<Database>();
        SettingsRepository::new(&database)
            .get("trashRetentionDays")
            .ok()
            .flatten()
            .and_then(|setting| serde_json::from_str::<Option<i64>>(&setting.value).ok())
            .flatten()
            .filter(|days| *days >= 0)
    };
    if should_run_cleanup(&today, last_cleanup_date.as_deref(), retention_days) {
        let database = app.state::<Database>();
        if let Err(error) =
            TaskRepository::new(&database).cleanup_trash(retention_days.unwrap_or(0))
        {
            eprintln!("scheduled trash cleanup failed: {error}");
        } else {
            *last_cleanup_date = Some(today.clone());
        }
    }
}

/// 查询最近一次备份文件内嵌的日期（`torder-backup-%Y%m%d-*.zip`，字典序即时间序）。
fn latest_backup_date(app: &AppHandle) -> Option<String> {
    let data_dir = app.path().app_data_dir().ok()?;
    backup::latest_backup_date(&data_dir.join(backup::BACKUP_DIR_NAME))
}

#[cfg(test)]
mod tests {
    use super::{local_date_key, should_run_backup, should_run_cleanup};

    #[test]
    fn backup_runs_when_no_backup_today() {
        assert!(should_run_backup("20261225", None, None));
        assert!(should_run_backup("20261225", Some("20261224"), Some("20261224")));
        // 从未备份过（None 不是今天的日期）也要补。
        assert!(should_run_backup("20261225", None, Some("20261201")));
    }

    #[test]
    fn backup_skipped_when_already_backed_up_today() {
        // 手动备份当天也算数。
        assert!(!should_run_backup(
            "20261225",
            Some("20261224"),
            Some("20261225")
        ));
        assert!(!should_run_backup("20261225", Some("20261225"), None));
    }

    #[test]
    fn cleanup_runs_once_per_day_when_configured() {
        assert!(should_run_cleanup("20261225", None, Some(30)));
        assert!(!should_run_cleanup("20261225", Some("20261225"), Some(30)));
        // 未配置保留天数（-1/null）永不执行。
        assert!(!should_run_cleanup("20261225", None, None));
    }

    #[test]
    fn local_date_key_matches_backup_stamp_format() {
        let key = local_date_key();
        assert_eq!(key.len(), 8);
        assert!(key.chars().all(|c| c.is_ascii_digit()));
    }
}

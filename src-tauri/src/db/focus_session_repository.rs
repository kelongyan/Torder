//! C-05 专注会话仓库。设备私有数据：不写 sync_changes、不进同步白名单，
//! 换设备各记各的（跨设备需求出现后再走白名单决策）。

use rusqlite::{params, Row};
use uuid::Uuid;

use crate::error::{RepositoryError, RepositoryResult};
use crate::models::{CreateFocusSessionInput, FocusSession};

use super::Database;

pub struct FocusSessionRepository<'database> {
    database: &'database Database,
}

impl<'database> FocusSessionRepository<'database> {
    pub fn new(database: &'database Database) -> Self {
        Self { database }
    }

    /// 记录一轮完成的专注。started_at 唯一索引 + INSERT OR IGNORE 保证幂等：
    /// 双窗口竞态写入同一轮时只落一条，冲突返回 None（调用方静默跳过）。
    pub fn create(
        &self,
        input: CreateFocusSessionInput,
    ) -> RepositoryResult<Option<FocusSession>> {
        if input.duration_sec <= 0 {
            return Err(RepositoryError::Validation(
                "focus session duration must be positive",
            ));
        }
        let id = Uuid::new_v4().to_string();
        let mut connection = self.database.connect()?;
        let transaction = connection.transaction()?;
        let inserted = transaction.execute(
            r#"
            INSERT OR IGNORE INTO focus_sessions
                (id, started_at, ended_at, duration_sec, focus_task_id)
            VALUES (?1, ?2, ?3, ?4, ?5)
            "#,
            params![
                id,
                input.started_at,
                input.ended_at,
                input.duration_sec,
                input.focus_task_id
            ],
        )?;
        transaction.commit()?;

        if inserted == 0 {
            // 唯一索引冲突（双窗口竞态写入同一轮）：幂等跳过。
            return Ok(None);
        }
        let session = connection.query_row(
            &format!("{} WHERE id = ?1", select_sessions()),
            params![id],
            map_session,
        )?;
        Ok(Some(session))
    }    /// 最近 `days` 天的会话，按结束时间倒序。
    pub fn list(&self, days: i64) -> RepositoryResult<Vec<FocusSession>> {
        let connection = self.database.connect()?;
        let mut statement = connection.prepare(&format!(
            "{} WHERE ended_at >= datetime('now', ?1) ORDER BY ended_at DESC",
            select_sessions()
        ))?;
        let sessions = statement
            .query_map(params![format!("-{} days", days.max(0))], map_session)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(sessions)
    }
}

fn select_sessions() -> &'static str {
    r#"
    SELECT id, started_at, ended_at, duration_sec, focus_task_id, created_at
    FROM focus_sessions
    "#
}

fn map_session(row: &Row<'_>) -> rusqlite::Result<FocusSession> {
    Ok(FocusSession {
        id: row.get(0)?,
        started_at: row.get(1)?,
        ended_at: row.get(2)?,
        duration_sec: row.get(3)?,
        focus_task_id: row.get(4)?,
        created_at: row.get(5)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_database() -> (Database, PathBuf) {
        let path =
            std::env::temp_dir().join(format!("torder-focus-session-{}.sqlite", Uuid::new_v4()));
        (Database::initialize(path.clone()).unwrap(), path)
    }

    #[test]
    fn creates_session_and_lists_recent() {
        let (database, path) = temp_database();
        let repository = FocusSessionRepository::new(&database);
        let created = repository
            .create(CreateFocusSessionInput {
                started_at: "2026-12-25T09:00:00.000Z".to_owned(),
                ended_at: "2026-12-25T09:25:00.000Z".to_owned(),
                duration_sec: 1500,
                focus_task_id: Some("task-1".to_owned()),
            })
            .unwrap()
            .expect("首个会话应写入成功");
        assert_eq!(created.duration_sec, 1500);
        assert_eq!(created.focus_task_id.as_deref(), Some("task-1"));

        let sessions = repository.list(7).unwrap();
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, created.id);
        drop(database);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn duplicate_started_at_is_ignored() {
        let (database, path) = temp_database();
        let repository = FocusSessionRepository::new(&database);
        let input = CreateFocusSessionInput {
            started_at: "2026-12-25T10:00:00.000Z".to_owned(),
            ended_at: "2026-12-25T10:45:00.000Z".to_owned(),
            duration_sec: 2700,
            focus_task_id: None,
        };
        assert!(repository.create(input.clone()).unwrap().is_some());
        assert!(
            repository.create(input).unwrap().is_none(),
            "同 started_at 的重复写入应返回 None"
        );
        drop(database);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn rejects_non_positive_duration() {
        let (database, path) = temp_database();
        let repository = FocusSessionRepository::new(&database);
        let result = repository.create(CreateFocusSessionInput {
            started_at: "2026-12-25T11:00:00.000Z".to_owned(),
            ended_at: "2026-12-25T11:00:00.000Z".to_owned(),
            duration_sec: 0,
            focus_task_id: None,
        });
        assert!(matches!(result, Err(RepositoryError::Validation(_))));
        drop(database);
        let _ = std::fs::remove_file(&path);
    }
}

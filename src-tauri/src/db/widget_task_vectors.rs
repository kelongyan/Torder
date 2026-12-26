//! 便签四段查询共享向量 · Rust 侧消费。
//! 与前端 `src/services/widgetQueryVectors.test.ts` 消费同一份
//! `src/services/__fixtures__/widget-task-vectors.json`。

#![cfg(test)]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use chrono::{DateTime, Duration, Local, SecondsFormat, Utc};
use rusqlite::{params, Connection};
use serde_json::{Map, Value};

use super::database::Database;
use super::task_repository::TaskRepository;

const VECTORS_JSON: &str =
    include_str!("../../../src/services/__fixtures__/widget-task-vectors.json");

static DB_SEQ: AtomicU32 = AtomicU32::new(0);

fn temp_database_path() -> PathBuf {
    let seq = DB_SEQ.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!("torder-wqv-{}-{}.db", std::process::id(), seq))
}

fn cleanup_database(path: &Path) {
    for suffix in ["", "-wal", "-shm"] {
        let _ = std::fs::remove_file(PathBuf::from(format!("{}{}", path.display(), suffix)));
    }
}

fn date_key_offset(offset_days: i64) -> String {
    let now = Local::now();
    let midnight = now.date_naive().and_hms_opt(0, 0, 0).expect("midnight");
    let naive = midnight + Duration::days(offset_days);
    naive.format("%Y-%m-%d").to_string()
}

/// 本地当天正午 → UTC RFC3339（任意机器时区下 date(due_at,'localtime') 都落在当天）。
fn local_noon_utc(offset_days: i64) -> String {
    let local = Local::now();
    let date = (local.date_naive() + Duration::days(offset_days))
        .and_hms_opt(12, 0, 0)
        .expect("noon");
    let local_dt = date
        .and_local_timezone(Local)
        .single()
        .expect("unambiguous local noon");
    local_dt.with_timezone(&Utc).to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn rfc3339_days_ago(now: DateTime<Utc>, days: f64) -> String {
    let dt = now + Duration::milliseconds((days * 86_400_000.0).round() as i64);
    dt.to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn render_date_key(raw: &str) -> String {
    match raw {
        "$today" => date_key_offset(0),
        "$yesterday" => date_key_offset(-1),
        "$tomorrow" => date_key_offset(1),
        "$dayBeforeYesterday" => date_key_offset(-2),
        other => other.to_owned(),
    }
}

fn render_due_at(raw: &str) -> String {
    match raw {
        "$todayNoon" => local_noon_utc(0),
        "$yesterdayNoon" => local_noon_utc(-1),
        "$tomorrowNoon" => local_noon_utc(1),
        other => other.to_owned(),
    }
}

fn str_of<'a>(map: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    map.get(key).and_then(Value::as_str)
}

fn str_or<'a>(map: &'a Map<String, Value>, key: &str, default: &'a str) -> &'a str {
    str_of(map, key).unwrap_or(default)
}

fn int_or(map: &Map<String, Value>, key: &str, default: i64) -> i64 {
    map.get(key).and_then(Value::as_i64).unwrap_or(default)
}

fn insert_task(connection: &Connection, raw: &Value, now: DateTime<Utc>) {
    let o = raw.as_object().expect("task must be object");
    let scheduled_date = str_of(o, "scheduledDate").map(render_date_key);
    let due_at = str_of(o, "dueAt").map(render_due_at);
    let created_at = o
        .get("createdAtOffsetMinutes")
        .and_then(Value::as_f64)
        .map(|mins| {
            (now + Duration::milliseconds((mins * 60_000.0) as i64))
                .to_rfc3339_opts(SecondsFormat::Millis, true)
        })
        .unwrap_or_else(|| rfc3339_days_ago(now, -2.0));
    let updated_at = o
        .get("updatedAtOffsetDays")
        .and_then(Value::as_f64)
        .map(|days| rfc3339_days_ago(now, days))
        .unwrap_or_else(|| rfc3339_days_ago(now, -0.001));
    let completed_at = str_of(o, "completedAt").map(str::to_owned).or_else(|| {
        o.get("completedAtOffsetDays")
            .and_then(Value::as_f64)
            .map(|days| rfc3339_days_ago(now, days))
    });
    let deleted_at = str_of(o, "deletedAt").map(|s| match s {
        "$yesterdayNoon" => local_noon_utc(-1),
        other => other.to_owned(),
    });
    let tags = o
        .get("tags")
        .and_then(Value::as_array)
        .map(|arr| serde_json::to_string(arr).expect("tags serializable"))
        .unwrap_or_else(|| "[]".to_owned());

    connection
        .execute(
            r#"
            INSERT INTO tasks (
                id, title, note, status, priority, list_id, scheduled_date, due_at,
                completed_at, sort_order, subtasks, tags, created_at, updated_at, deleted_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, '[]', ?11, ?12, ?13, ?14)
            "#,
            params![
                str_or(o, "id", ""),
                str_or(o, "title", "未命名"),
                str_of(o, "note"),
                str_or(o, "status", "todo"),
                int_or(o, "priority", 0),
                str_or(o, "listId", "work"),
                scheduled_date,
                due_at,
                completed_at,
                int_or(o, "sortOrder", 0),
                tags,
                created_at,
                updated_at,
                deleted_at,
            ],
        )
        .expect("insert widget vector task");
}

#[test]
fn rust_widget_tab_query_matches_shared_vectors() {
    let root: Value = serde_json::from_str(VECTORS_JSON).expect("vectors JSON valid");
    let cases = root["cases"].as_array().expect("cases array");
    assert!(!cases.is_empty(), "vectors must not be empty");

    for case in cases {
        let case_obj = case.as_object().expect("case object");
        let name = str_or(case_obj, "name", "(unnamed)");
        let path = temp_database_path();
        let database = Database::initialize(path.clone()).expect("init db");
        let connection = database.connect().expect("connect");
        let now = Utc::now();

        for task in case_obj["tasks"].as_array().expect("tasks array") {
            insert_task(&connection, task, now);
        }
        drop(connection);

        let date_key = date_key_offset(0);
        let limit = case_obj.get("limit").and_then(Value::as_i64);
        let now_iso = now.to_rfc3339_opts(SecondsFormat::Millis, true);
        let batch = TaskRepository::new(&database)
            .query_for_widget_tab_at(
                str_or(case_obj, "tab", "todo"),
                &date_key,
                limit,
                &now_iso,
            )
            .unwrap_or_else(|e| panic!("查询失败 [{name}]: {e}"));

        let ids: Vec<String> = batch.tasks.into_iter().map(|t| t.id).collect();
        let expected: Vec<String> = case_obj["expectIds"]
            .as_array()
            .expect("expectIds")
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect();
        let has_more = case_obj
            .get("expectHasMore")
            .and_then(Value::as_bool)
            .unwrap_or(false);

        cleanup_database(&path);
        assert_eq!(ids, expected, "向量 expectIds 不符: {name}");
        assert_eq!(batch.has_more, has_more, "向量 expectHasMore 不符: {name}");
    }
}

#[test]
fn invalid_widget_tab_is_rejected() {
    let path = temp_database_path();
    let database = Database::initialize(path.clone()).expect("init db");
    let result =
        TaskRepository::new(&database).query_for_widget_tab("archived", "2026-12-26", None);
    assert!(result.is_err());
    cleanup_database(&path);
}

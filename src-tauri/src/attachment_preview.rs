//! B-07：附件应用内预览（图片）。
//!
//! 只做「读字节 → base64 data URL」这一段纯逻辑：命令层负责按 id 取附件、
//! 校验 kind 与 mime。CSP 只放行 `img-src data:`，不允许 frame/object，
//! 因此预览范围限定图片（PDF 等仍走系统打开）。
use std::path::Path;

use base64::Engine as _;

/// 单个预览的内存上限：12MB 源文件（base64 后约 16MB data URL）。
pub const MAX_PREVIEW_BYTES: u64 = 12 * 1024 * 1024;

pub fn build_data_url(path: &Path, mime: &str, max_bytes: u64) -> Result<String, String> {
    if !mime.starts_with("image/") {
        return Err("该文件类型暂不支持应用内预览".to_owned());
    }
    let metadata = std::fs::metadata(path).map_err(|error| format!("读取附件失败：{error}"))?;
    if !metadata.is_file() {
        return Err("附件不是可预览的文件".to_owned());
    }
    if metadata.len() > max_bytes {
        return Err(format!(
            "文件较大（{}），请用系统应用打开",
            human_size(metadata.len())
        ));
    }
    let bytes = std::fs::read(path).map_err(|error| format!("读取附件失败：{error}"))?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{mime};base64,{encoded}"))
}

fn human_size(bytes: u64) -> String {
    const KB: f64 = 1024.0;
    const MB: f64 = 1024.0 * 1024.0;
    let value = bytes as f64;
    if value >= MB {
        format!("{:.0} MB", value / MB)
    } else {
        format!("{:.0} KB", (value / KB).max(1.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_file(name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!(
            "torder-preview-{}-{name}",
            std::process::id()
        ));
        std::fs::write(&path, bytes).expect("write temp file");
        path
    }

    /// 1x1 透明 PNG。
    const PNG_1X1: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F,
        0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00,
        0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];

    #[test]
    fn builds_data_url_with_declared_mime() {
        let path = temp_file("ok.png", PNG_1X1);
        let url = build_data_url(&path, "image/png", MAX_PREVIEW_BYTES).expect("preview");
        assert!(url.starts_with("data:image/png;base64,"));
        let encoded = url.trim_start_matches("data:image/png;base64,");
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .expect("decode");
        assert_eq!(decoded, PNG_1X1);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn rejects_non_image_mime() {
        let path = temp_file("doc.pdf", b"%PDF");
        let error =
            build_data_url(&path, "application/pdf", MAX_PREVIEW_BYTES).expect_err("must reject");
        assert!(error.contains("暂不支持"), "unexpected error: {error}");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn rejects_oversized_file_before_reading() {
        let big = vec![0u8; 2048];
        let path = temp_file("big.png", &big);
        let error = build_data_url(&path, "image/png", 1024).expect_err("must reject");
        assert!(error.contains("文件较大"), "unexpected error: {error}");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn rejects_missing_file() {
        let path = std::env::temp_dir().join("torder-preview-missing.png");
        let error =
            build_data_url(&path, "image/png", MAX_PREVIEW_BYTES).expect_err("must reject");
        assert!(error.contains("读取附件失败"), "unexpected error: {error}");
    }
}

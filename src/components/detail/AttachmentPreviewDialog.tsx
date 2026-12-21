import { useEffect, useState } from "react";
import { ExternalLink, Loader2, X } from "lucide-react";
import type { Attachment, AttachmentPreview } from "../../types/database";
import { readAttachmentPreview } from "../../services/attachmentService";
import { normalizeError } from "../../utils/normalizeError";

/**
 * B-07：图片附件预览浮层。
 *
 * 只把 Rust 返回的 data URL 交给 <img> 渲染（CSP `img-src data:` 放行）；
 * 非图片 / 超大 / 读取失败时展示原因并保留「用系统打开」入口。
 */
export function AttachmentPreviewDialog({
  attachment,
  onClose,
  onOpenExternal,
}: {
  attachment: Attachment;
  onClose: () => void;
  onOpenExternal: (attachment: Attachment) => void;
}) {
  const [preview, setPreview] = useState<AttachmentPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void readAttachmentPreview(attachment.id)
      .then((next) => {
        if (active) {
          setPreview(next);
          setError(null);
        }
      })
      .catch((previewError: unknown) => {
        if (active) setError(normalizeError(previewError));
      });
    return () => {
      active = false;
    };
  }, [attachment.id]);

  return (
    <div
      className="dialog-overlay attachment-preview-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="attachment-preview-card"
        role="dialog"
        aria-modal="true"
        aria-label={`预览 ${attachment.displayName}`}
      >
        <header className="attachment-preview-head">
          <strong>{attachment.displayName}</strong>
          <button
            type="button"
            className="icon-button compact"
            onClick={onClose}
            aria-label="关闭预览"
          >
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="attachment-preview-body">
          {error ? (
            <p className="attachment-preview-error" role="alert">
              {error}
            </p>
          ) : preview ? (
            <img src={preview.dataUrl} alt={attachment.displayName} />
          ) : (
            <div className="attachment-preview-loading" role="status">
              <Loader2 aria-hidden="true" className="icon-sm is-spinning" />
              加载中...
            </div>
          )}
        </div>
        <footer className="attachment-preview-foot">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onOpenExternal(attachment)}
          >
            <ExternalLink aria-hidden="true" className="icon-sm" />
            用系统打开
          </button>
          <button type="button" className="btn-secondary" onClick={onClose}>
            关闭
          </button>
        </footer>
      </section>
    </div>
  );
}

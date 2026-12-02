import { useEffect, useState } from 'react';
import type { ExportLineEnding } from '../core/state.ts';

interface StateExportDialogProps {
  open: boolean;
  serialize: (
    format: 'json' | 'jsonc',
    comment: string,
    lineEnding: ExportLineEnding,
  ) => string;
  onExport: (
    format: 'json' | 'jsonc',
    comment: string,
    lineEnding: ExportLineEnding,
  ) => void;
  onClose: () => void;
}

/** 换行符选项（默认 Linux = LF） */
const LINE_ENDINGS: { value: ExportLineEnding; label: string; hint: string }[] = [
  { value: 'lf', label: 'Linux', hint: 'LF（\\n）· 默认' },
  { value: 'crlf', label: 'Windows', hint: 'CRLF（\\r\\n）' },
  { value: 'cr', label: 'macOS', hint: 'CR（\\r）· 旧式 Mac 换行' },
];

function chipClass(active: boolean): string {
  return active ? 'log-panel__chip log-panel__chip--active' : 'log-panel__chip';
}

export default function StateExportDialog({
  open,
  serialize,
  onExport,
  onClose,
}: StateExportDialogProps) {
  const [format, setFormat] = useState<'json' | 'jsonc'>('json');
  const [copyStatus, setCopyStatus] = useState('');
  /** 导出文本最前面的自由注释（导入时被忽略） */
  const [comment, setComment] = useState('');
  /** 导出文本的换行符（默认 Linux / LF） */
  const [lineEnding, setLineEnding] = useState<ExportLineEnding>('lf');
  /** 复制 / 导出用的原文（带所选换行符） */
  const text = open ? serialize(format, comment, lineEnding) : '';
  // 预览统一用 LF：CR 单独出现在 <pre> 里不会换行
  const preview = text.replace(/\r\n?/g, '\n');

  useEffect(() => {
    if (!open) return;
    setFormat('json');
    setCopyStatus('');
    setComment('');
    setLineEnding('lf');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  async function copyState() {
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
    catch {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        copied = document.execCommand('copy');
      }
      catch {
        copied = false;
      }
      finally {
        area.remove();
      }
    }
    setCopyStatus(copied ? '✅ 已复制' : '复制失败，请手动选择文本复制');
    window.setTimeout(() => setCopyStatus(''), 2000);
  }

  if (!open) return null;

  return (
    <div className="log-overlay" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="导出当前局面"
        onClick={event => event.stopPropagation()}
        className="log-panel"
      >
        <div className="log-panel__header">
          <div className="log-panel__title">导出当前局面</div>
          <button className="log-panel__close" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <label className="state-export__comment">
          <span>注释</span>
          <input
            type="text"
            value={comment}
            spellCheck={false}
            placeholder="可选，写在导出文本最前面的 comment 字段里（导入时忽略）"
            onChange={event => {
              setComment(event.target.value);
              setCopyStatus('');
            }}
          />
        </label>

        <div className="state-export__newline">
          <span>换行符</span>
          {LINE_ENDINGS.map(({ value, label, hint }) => (
            <button
              key={value}
              className={chipClass(lineEnding === value)}
              title={hint}
              onClick={() => {
                setLineEnding(value);
                setCopyStatus('');
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <pre className="log-text">{preview}</pre>

        <div className="log-panel__footer">
          <div className="log-panel__chip-group">
            {([
              ['json', 'JSON'],
              ['jsonc', 'JSONC'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                onClick={() => {
                  setFormat(value);
                  setCopyStatus('');
                }}
                className={chipClass(format === value)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="log-panel__spacer" />
          {copyStatus && <span className="log-panel__count">{copyStatus}</span>}
          <button onClick={copyState} className="log-panel__button">
            📋 复制到剪贴板
          </button>
          <button
            onClick={() => onExport(format, comment, lineEnding)}
            className="log-panel__button log-panel__button--primary"
          >
            ⬇ 导出 {format.toUpperCase()}
          </button>
          <button onClick={onClose} className="log-panel__button">
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}

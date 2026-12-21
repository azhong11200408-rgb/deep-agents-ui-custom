"use client";

import React from "react";
import { FileText, Image as ImageIcon, Loader2, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActiveDocument } from "@/app/types/types";
import { cn } from "@/lib/utils";
import {
  ACCEPTED_EXTENSIONS,
  DOCUMENT_TYPE_HINT,
  formatBytes,
  useDocumentUpload,
  type DocumentUploadController,
} from "@/app/utils/documentUpload";

export function HiddenFileInput({
  controller,
}: {
  controller: DocumentUploadController;
}) {
  return (
    <input
      ref={controller.inputRef}
      type="file"
      accept={ACCEPTED_EXTENSIONS}
      className="hidden"
      onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void controller.handleFile(file);
      }}
    />
  );
}

/** 输入框顶部的紧凑文档 chip（带移除按钮） */
export function DocumentChip({
  document,
  disabled = false,
  onRemove,
  className,
}: {
  document: ActiveDocument;
  disabled?: boolean;
  onRemove: () => void;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs text-foreground",
        className
      )}
    >
      <FileText size={13} className="shrink-0 text-[hsl(var(--primary))]" />
      <span
        className="max-w-[240px] truncate font-medium"
        title={document.filename}
      >
        {document.filename}
      </span>
      <span className="shrink-0 tabular-nums text-muted-foreground">
        {formatBytes(document.size)}
      </span>
      <button
        type="button"
        aria-label="移除文档"
        className="ml-0.5 text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed"
        disabled={disabled}
        onClick={onRemove}
      >
        <X size={13} />
      </button>
    </span>
  );
}

/** 输入框上方的图片附件缩略卡：点击查看大图，右上角移除 */
export function ImageAttachmentTile({
  document,
  previewUrl,
  disabled = false,
  onRemove,
  onPreview,
}: {
  document: ActiveDocument;
  previewUrl?: string | null;
  disabled?: boolean;
  onRemove: () => void;
  onPreview?: () => void;
}) {
  const canPreview = Boolean(previewUrl && onPreview);
  const meta = `${document.filename} · ${formatBytes(document.size)}`;
  return (
    <div
      className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-border bg-muted/40 shadow-sm"
      title={canPreview ? `${meta}（点击查看大图）` : meta}
    >
      {previewUrl ? (
        <button
          type="button"
          onClick={onPreview}
          disabled={!canPreview}
          aria-label={`查看图片 ${document.filename}`}
          className={cn(
            "block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[hsl(var(--primary)/0.6)]",
            canPreview ? "cursor-zoom-in" : "cursor-default"
          )}
        >
          <img
            src={previewUrl}
            alt={document.filename}
            className="h-full w-full object-cover"
          />
        </button>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 p-1.5 text-center text-muted-foreground">
          <ImageIcon size={18} className="shrink-0" />
          <span className="line-clamp-2 break-all text-[10px] leading-tight">
            {document.filename}
          </span>
        </div>
      )}
      <button
        type="button"
        aria-label="移除图片"
        title="移除图片"
        disabled={disabled}
        onClick={onRemove}
        className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white shadow-sm transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <X size={12} />
      </button>
    </div>
  );
}

/** 左下角工具栏里的「上传 / 更换文档」图标按钮（自带隐藏 input） */
export function DocumentUploadButton({
  controller,
  document,
  disabled = false,
  label = "上传文档",
}: {
  controller: DocumentUploadController;
  document?: ActiveDocument | null;
  disabled?: boolean;
  label?: string;
}) {
  const text = controller.uploading
    ? "上传中…"
    : document
      ? "更换文档"
      : label;
  return (
    <>
      <HiddenFileInput controller={controller} />
      <button
        type="button"
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60",
          controller.error && "text-destructive"
        )}
        disabled={disabled || controller.uploading}
        onClick={controller.pickFile}
        title={`${text}（${DOCUMENT_TYPE_HINT}）`}
        aria-label={text}
      >
        {controller.uploading ? (
          <Loader2 size={15} className="animate-spin" />
        ) : (
          <Paperclip size={15} />
        )}
        <span className="hidden sm:inline">{text}</span>
      </button>
    </>
  );
}

interface DocumentUploaderProps {
  document: ActiveDocument | null;
  disabled?: boolean;
  onUpload: (file: File) => Promise<void>;
  onRemove: () => void;
  onUploadingChange: (uploading: boolean) => void;
}

/** 旧版整行上传器（保留兼容），内部复用共享校验逻辑 */
export function DocumentUploader({
  document,
  disabled = false,
  onUpload,
  onRemove,
  onUploadingChange,
}: DocumentUploaderProps) {
  const controller = useDocumentUpload({ onUpload, onUploadingChange });
  const uploading = controller.uploading;

  return (
    <div className="border-b border-border px-[18px] py-2">
      <div className="flex min-h-8 flex-wrap items-center gap-2">
        <HiddenFileInput controller={controller} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-muted-foreground hover:text-foreground"
          disabled={disabled || uploading}
          onClick={controller.pickFile}
        >
          {uploading ? (
            <Loader2 size={16} className="mr-2 animate-spin" />
          ) : (
            <Paperclip size={16} className="mr-2" />
          )}
          {uploading ? "上传中…" : document ? "更换文档" : "上传文档"}
        </Button>
        {!document && (
          <span className="text-xs text-muted-foreground">
            {DOCUMENT_TYPE_HINT}
          </span>
        )}
        {document && (
          <div className="flex min-w-0 items-center gap-2 rounded-md border border-border bg-muted/40 px-2 py-1 text-xs">
            <FileText size={14} className="shrink-0 text-muted-foreground" />
            <span className="max-w-64 truncate" title={document.filename}>
              {document.filename}
            </span>
            <span className="shrink-0 text-muted-foreground">
              {formatBytes(document.size)}
            </span>
            <button
              type="button"
              aria-label="移除文档"
              className="text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed"
              disabled={disabled || uploading}
              onClick={() => {
                controller.clearError();
                onRemove();
              }}
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>
      {controller.error && (
        <p className="m-0 mt-1 text-xs text-destructive">{controller.error}</p>
      )}
    </div>
  );
}

"use client";

import React, { useRef, useState } from "react";
import { FileText, Loader2, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActiveDocument } from "@/app/types/types";

const ACCEPTED_EXTENSIONS = ".md,.txt,.pdf,.docx,.xlsx,.pptx";
const MAX_FILE_BYTES = 20 * 1024 * 1024;

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

interface DocumentUploaderProps {
  document: ActiveDocument | null;
  disabled?: boolean;
  onUpload: (file: File) => Promise<void>;
  onRemove: () => void;
  onUploadingChange: (uploading: boolean) => void;
}

export function DocumentUploader({
  document,
  disabled = false,
  onUpload,
  onRemove,
  onUploadingChange,
}: DocumentUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateUploading = (value: boolean) => {
    setUploading(value);
    onUploadingChange(value);
  };

  const handleFile = async (file: File) => {
    setError(null);
    if (file.size > MAX_FILE_BYTES) {
      setError("文件不能超过 20 MiB");
      return;
    }
    updateUploading(true);
    try {
      await onUpload(file);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "文件上传失败");
    } finally {
      updateUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="border-b border-border px-[18px] py-2">
      <div className="flex min-h-8 flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-muted-foreground hover:text-foreground"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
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
            支持 MD、TXT、PDF、Word、Excel、PPT，最大 20 MiB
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
                setError(null);
                onRemove();
              }}
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>
      {error && (
        <p className="mt-1 text-xs text-destructive">{error}</p>
      )}
    </div>
  );
}

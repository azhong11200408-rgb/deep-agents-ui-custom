"use client";

import { useCallback, useRef, useState } from "react";

export const ACCEPTED_EXTENSIONS =
  ".md,.txt,.pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg,.webp,.bmp";
const ACCEPTED_EXTENSION_SET = new Set(ACCEPTED_EXTENSIONS.split(","));
export const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".bmp"]);
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const DOCUMENT_TYPE_HINT =
  "支持 MD、TXT、PDF、Word、Excel、PPT 与图片（PNG/JPG/WEBP/BMP），最大 20 MiB";

/** 剪贴板图片 MIME → 扩展名；未列出的类型按 MIME 子类型推导，未知类型统一按 PNG 处理 */
const CLIPBOARD_MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/bmp": "bmp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/tiff": "tiff",
  "image/heic": "heic",
  "image/avif": "avif",
};

export function fileExtension(name: string): string {
  const dotIndex = name.lastIndexOf(".");
  return dotIndex >= 0 ? name.slice(dotIndex).toLowerCase() : "";
}

export function isImageFileName(name: string): boolean {
  return IMAGE_EXTENSIONS.has(fileExtension(name));
}

function isImageMime(type: string): boolean {
  return type.toLowerCase().startsWith("image/");
}

/** 把剪贴板里的图片 blob 包成带稳定文件名的 File，便于走统一上传与校验 */
export function buildPastedImageFile(blob: Blob, now: Date = new Date()): File {
  const mime = blob.type.toLowerCase();
  const subtype = mime.split("/")[1]?.replace(/[^a-z0-9]+/g, "") ?? "";
  const extension = CLIPBOARD_MIME_EXTENSIONS[mime] ?? subtype ?? "png";
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const type = blob.type || "image/png";
  return new File([blob], `粘贴图片-${stamp}.${extension || "png"}`, { type });
}

/** 剪贴板里是否带有图片（截图、复制的图片文件或网页图片） */
export function clipboardHasImage(data: DataTransfer | null | undefined): boolean {
  if (!data) return false;
  const hasImageItem = Array.from(data.items ?? []).some(
    (item) => item.kind === "file" && isImageMime(item.type)
  );
  if (hasImageItem) return true;
  return Array.from(data.files ?? []).some(
    (file) => isImageMime(file.type) || isImageFileName(file.name)
  );
}

/**
 * 从剪贴板取出图片并包成可上传的 File。
 * 优先读取 items（截图工具与浏览器复制图片都走这里），
 * 取不到时再回退到 files（如从资源管理器复制的图片文件，保留原文件名）。
 */
export function getClipboardImageFile(
  data: DataTransfer | null | undefined,
  now: Date = new Date()
): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file" || !isImageMime(item.type)) continue;
    const blob = item.getAsFile();
    if (blob) return buildPastedImageFile(blob, now);
  }
  for (const file of Array.from(data.files ?? [])) {
    if (!isImageMime(file.type) && !isImageFileName(file.name)) continue;
    return isImageFileName(file.name) ? file : buildPastedImageFile(file, now);
  }
  return null;
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

/** 文档上传前的统一校验：扩展名与大小。通过返回 null，否则返回错误文案 */
export function validateDocumentFile(file: File): string | null {
  const extension = fileExtension(file.name);
  if (!ACCEPTED_EXTENSION_SET.has(extension)) {
    return `不支持的文件类型「${extension || "无扩展名"}」，${DOCUMENT_TYPE_HINT}`;
  }
  if (file.size > MAX_FILE_BYTES) {
    return "文件不能超过 20 MiB";
  }
  return null;
}

/**
 * 共享的文档上传逻辑：隐藏 file input + 校验 + 上传状态 / 错误。
 * 供输入框紧凑模式与欢迎页拖拽上传卡片复用。
 */
export function useDocumentUpload({
  onUpload,
  onUploadingChange,
}: {
  onUpload: (file: File) => Promise<void>;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onUploadingChangeRef = useRef(onUploadingChange);

  const setUploadingState = useCallback((value: boolean) => {
    setUploading(value);
    onUploadingChangeRef.current?.(value);
  }, []);

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
      const validationError = validateDocumentFile(file);
      if (validationError) {
        setError(validationError);
        return;
      }
      setUploadingState(true);
      try {
        await onUpload(file);
      } catch (uploadError) {
        setError(
          uploadError instanceof Error ? uploadError.message : "文件上传失败"
        );
      } finally {
        setUploadingState(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [onUpload, setUploadingState]
  );

  const pickFile = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return {
    inputRef,
    uploading,
    error,
    setError,
    handleFile,
    pickFile,
    clearError,
  };
}

export type DocumentUploadController = ReturnType<typeof useDocumentUpload>;

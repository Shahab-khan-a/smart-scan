/**
 * Typed errors for Clean Scan.
 *
 * Every user-facing failure goes through AppError so screens can show a
 * short, honest message instead of a raw exception. Never surface a raw
 * stack trace or a native error string to the user.
 */

export type AppErrorCode =
  | 'permission-denied'
  | 'no-image-selected'
  | 'image-too-large'
  | 'unsupported-format'
  | 'decode-failed'
  | 'encode-failed'
  | 'enhance-failed'
  | 'save-failed'
  | 'share-failed'
  | 'storage-failed'
  | 'unknown';

export class AppError extends Error {
  readonly code: AppErrorCode;

  constructor(code: AppErrorCode, message?: string) {
    super(message ?? userFriendlyMessage(code));
    this.name = 'AppError';
    this.code = code;
  }
}

/** Short, plain-language message for each error code. */
export function userFriendlyMessage(code: AppErrorCode): string {
  switch (code) {
    case 'permission-denied':
      return 'Permission needed. Please allow camera or photo access in your device settings and try again.';
    case 'no-image-selected':
      return 'No image was selected. Pick a photo or take one to continue.';
    case 'image-too-large':
      return 'This image is too large to process on this device. Try a smaller image.';
    case 'unsupported-format':
      return 'This image format is not supported. Please use a JPEG or PNG image.';
    case 'decode-failed':
      return 'This image could not be read. It may be damaged — please try another image.';
    case 'encode-failed':
      return 'The cleaned image could not be saved. Please try again.';
    case 'enhance-failed':
      return 'Cleaning failed for this image. Please try again, or try different settings.';
    case 'save-failed':
      return 'The image could not be saved. Please check your storage and try again.';
    case 'share-failed':
      return 'Sharing was cancelled or failed. Please try again.';
    case 'storage-failed':
      return 'Your saved images could not be loaded. Your history is still safe — please restart the app.';
    case 'unknown':
    default:
      return 'Something went wrong. Please try again.';
  }
}

/** Wrap an unknown thrown value into an AppError, preserving the code
 *  when it already is one. */
export function toAppError(error: unknown, fallback: AppErrorCode = 'unknown'): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof Error) {
    return new AppError(fallback, error.message);
  }
  return new AppError(fallback);
}

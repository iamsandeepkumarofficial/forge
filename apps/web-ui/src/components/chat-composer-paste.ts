export const LARGE_PASTE_CHAR_THRESHOLD = 2000;

export function shouldAttachPasteAsFile(
  text: string,
  threshold = LARGE_PASTE_CHAR_THRESHOLD
): boolean {
  return text.length >= threshold;
}

export function textFileFromPaste(text: string, now = Date.now()): File {
  return new File([text], `pasted-${now}.txt`, {
    type: "text/plain"
  });
}

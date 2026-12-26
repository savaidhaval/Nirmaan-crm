// core/filecheck.js — is an uploaded file really what it says it is? Looks at the name, the declared type and the bytes.
// The browser's own word (file.type) is never enough: the first bytes must match, and an Office file must hold a document and no macros.

export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv', 'text/plain',
  'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/mpeg'];

// Names that a computer may run or a browser may open as a page, whatever the declared type.
const BAD_NAME = /\.(svgz?|x?html?|shtml|mht(ml)?|xml|xsl|js|mjs|jse|vbs?|vbe|wsf|hta|exe|dll|com|scr|pif|msi|msix|bat|cmd|ps1|sh|jar|apk|app|dmg|iso|img|lnk|url|reg|php\d?|phtml|asp|aspx|jsp|cgi|py|pl|docm|dotm|xlsm|xltm|xlam|pptm)$/i;

const at = (h, i, ...b) => b.every((x, k) => h[i + k] === x);
const text = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];

export function firstBytesOk(type, h) {
  switch (type) {
    case 'application/pdf': return at(h, 0, 0x25, 0x50, 0x44, 0x46);
    case 'image/png': return at(h, 0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case 'image/jpeg': return at(h, 0, 0xff, 0xd8, 0xff);
    case 'image/webp': return at(h, 0, 0x52, 0x49, 0x46, 0x46) && at(h, 8, 0x57, 0x45, 0x42, 0x50);
    case 'image/heic': return at(h, 4, 0x66, 0x74, 0x79, 0x70) && HEIC_BRANDS.includes(text(h.subarray(8, 12)));
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': return at(h, 0, 0x50, 0x4b, 0x03, 0x04);
    case 'application/msword': case 'application/vnd.ms-excel': return at(h, 0, 0xd0, 0xcf, 0x11, 0xe0);
    case 'text/plain': case 'text/csv': return !h.includes(0);
    case 'audio/webm': return at(h, 0, 0x1a, 0x45, 0xdf, 0xa3);                 // voice notes from Android
    case 'audio/ogg': return at(h, 0, 0x4f, 0x67, 0x67, 0x53);
    case 'audio/mp4': case 'audio/x-m4a': case 'audio/aac': return at(h, 4, 0x66, 0x74, 0x79, 0x70) || at(h, 0, 0xff, 0xf1) || at(h, 0, 0xff, 0xf9);   // iPhone
    case 'audio/mpeg': return at(h, 0, 0x49, 0x44, 0x33) || at(h, 0, 0xff, 0xfb) || at(h, 0, 0xff, 0xf3);
    default: return false;
  }
}

// Returns '' when the file may be kept, otherwise a plain message. Reads the first 1 KB, and for Word and Excel files the last 64 KB
// (the list of parts inside sits there), never the whole file.
export async function fileProblem(file) {
  if (!UPLOAD_TYPES.includes(file.type)) return 'This file type is not allowed. Please upload JPG, PNG, PDF, CSV, or documents only.';
  const name = String(file.name || '').trim().replace(/[.\s]+$/, '');
  if (/\.(svgz?|html?)$/i.test(name)) return 'SVG and HTML files are not allowed for security.';
  if (BAD_NAME.test(name)) return 'This kind of file is not allowed for security. Please save it as a PDF, Word, Excel or picture file.';
  if (!file.size) return 'This file is empty. Please choose it again.';
  const mismatch = 'The file contents do not match its type. Re-save it as a normal PDF, JPG or PNG and try again.';
  if (!firstBytesOk(file.type, new Uint8Array(await file.slice(0, 1024).arrayBuffer()))) return mismatch;
  if (file.type.includes('openxmlformats')) {
    const parts = text(new Uint8Array(await file.slice(Math.max(0, file.size - 65536)).arrayBuffer()));
    if (!parts.includes('[Content_Types].xml')) return mismatch;
    if (/vbaProject\.bin/i.test(parts)) return 'This Office file has macros (small programs) inside. Save it as a normal .docx or .xlsx, or as a PDF, and try again.';
  }
  return '';
}

import { Injectable } from '@angular/core';
import { Row } from '@app/core/models/api.model';

@Injectable({ providedIn: 'root' })
export class DocumentViewerService {
  private source(document: Row): string {
    try {
      const url = new URL(String(document['SecureUrl'] ?? ''));
      return url.protocol === 'https:' ? url.href : '';
    } catch {
      return '';
    }
  }

  previewUrl(document: Row): string {
    const source = this.source(document);
    if (!source) return '';
    const name = String(document['FileName'] ?? new URL(source).pathname);
    const mime = String(document['MimeType'] ?? '').toLowerCase();
    // Office viewers receive the source URL; use only for shareable preview documents.
    if (/\.(docx?|xlsx?|pptx?)$/i.test(name) || /wordprocessingml|spreadsheetml|presentationml|msword|ms-excel|ms-powerpoint/.test(mime)) {
      return 'https://view.officeapps.live.com/op/view.aspx?src=' + encodeURIComponent(source);
    }
    return source;
  }

  downloadUrl(document: Row): string {
    const source = this.source(document);
    if (!source) return '';
    const url = new URL(source);
    if (url.hostname === 'res.cloudinary.com') {
      url.pathname = url.pathname.replace('/upload/', '/upload/fl_attachment/');
    }
    return url.href;
  }
}

import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import Swal from 'sweetalert2';
import { AppService } from 'src/app/services/app.service';

/**
 * Uploads a cropped profile photo exactly as the old crop modal did:
 * POST <api>/upload?q=<profile_id>, FormData field "file", Bearer refresh key.
 * Shows a loading alert while it runs and the same success / error messages.
 */
@Injectable({ providedIn: 'root' })
export class ProfilePhotoUploadService {
  constructor(private http: HttpClient, private app: AppService) {}

  /**
   * Uploads the files one after another. Resolves with how many were accepted.
   * `quiet` skips the final success alert (the caller shows its own).
   */
  async upload(files: File[], quiet = false): Promise<number> {
    let ok = 0;
    let lastMessage = '';
    for (let i = 0; i < files.length; i++) {
      Swal.fire({
        title: files.length > 1 ? `Uploading photo ${i + 1} of ${files.length}…` : 'Uploading photo…',
        text: 'Please wait',
        allowOutsideClick: false,
        allowEscapeKey: false,
        showConfirmButton: false,
        didOpen: () => Swal.showLoading(),
      });
      try {
        const res: any = await this.send(files[i]);
        if (res?.success) {
          ok++;
          lastMessage = res.message || 'Photo uploaded';
        } else {
          await Swal.fire('Upload failed', res?.message || 'Upload failed. Please try again.', 'error');
          return ok;
        }
      } catch {
        await Swal.fire('Upload failed', 'Could not upload your photo. Please check your connection and try again.', 'error');
        return ok;
      }
    }
    if (ok && !quiet) {
      await Swal.fire({
        icon: 'success',
        title: ok > 1 ? `${ok} photos uploaded` : lastMessage,
        text: 'New photos are reviewed by our team before they appear on your profile.',
      });
    } else {
      Swal.close();
    }
    return ok;
  }

  private send(file: File): Promise<any> {
    const data = new FormData();
    data.append('file', file);
    const headers = new HttpHeaders().set('Authorization', `Bearer ${this.app.authStatus._refreshkey}`);
    const url = `${this.app.getApipath()}upload?q=${this.app.authStatus.profile_id}`;
    return this.http.post<any>(url, data, { headers }).toPromise();
  }
}

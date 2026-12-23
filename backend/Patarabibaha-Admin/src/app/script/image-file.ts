import Swal from 'sweetalert2';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_IMAGE_SIZE_MB = 5;

/** Reads the picture chosen in a file input as a data URL, after checking its type and size. */
export function readImageFile(event: any, onLoad: (dataUrl: string) => void): void {
  const file: File = (event.dataTransfer || event.target).files[0];
  if (!file) return;
  if (!IMAGE_TYPES.includes(file.type)) {
    Swal.fire({ icon: 'error', text: 'Please choose a JPG, PNG, GIF or WEBP image.' });
    return;
  }
  if (file.size > MAX_IMAGE_SIZE_MB * 1024 * 1024) {
    Swal.fire({ icon: 'error', text: `The image must not be larger than ${MAX_IMAGE_SIZE_MB} MB.` });
    return;
  }
  const reader = new FileReader();
  reader.onload = () => onLoad(reader.result as string);
  reader.readAsDataURL(file);
}

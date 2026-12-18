const config = require('../config/operatorPortal');
function validateFile(file) {
  if (!file?.buffer || !Buffer.isBuffer(file.buffer) || !file.filename) throw Object.assign(new Error('Choose a file.'), { status: 400 });
  if (file.buffer.length > config.maxUploadBytes) throw Object.assign(new Error('File must be 3 MB or smaller.'), { status: 413 });
  const extension = file.filename.toLowerCase().split('.').pop();
  if (file.buffer.subarray(0, 5).toString() === '%PDF-' && extension === 'pdf') return 'application/pdf';
  if (file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff && ['jpg', 'jpeg'].includes(extension)) return 'image/jpeg';
  if (file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && extension === 'png') return 'image/png';
  throw Object.assign(new Error('File bytes do not match an allowed PDF, JPG or PNG extension.'), { status: 400 });
}
async function scanFile() { return 'not_scanned'; }
module.exports = { validateFile, scanFile };

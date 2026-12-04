import assert from 'node:assert/strict';
import { takeSelectedFiles, isSupportedReferenceVideoFile, normalizePickedMediaFile } from '../src/media-file-selection.js';

const selected = [
  { name: '门店照片1.jpg', size: 1024 },
  { name: '门店照片2.jpg', size: 2048 },
  { name: '门店照片3.jpg', size: 3072 }
];
let liveFiles = selected;
const input = {
  get files() { return liveFiles; },
  set value(value) {
    assert.equal(value, '', 'picker should be reset after snapshot');
    liveFiles = [];
  }
};

const snapshot = takeSelectedFiles(input);
assert.deepEqual(snapshot, selected);
assert.equal(snapshot.length, 3);
assert.equal(liveFiles.length, 0, 'test picker simulates a live FileList cleared by input reset');
assert.notEqual(snapshot, liveFiles, 'snapshot must be independent from the picker FileList');

assert.equal(isSupportedReferenceVideoFile({ name: 'reference.mp4', type: 'application/octet-stream' }), true);
assert.equal(isSupportedReferenceVideoFile({ name: 'reference.mov', type: '' }), true);
assert.equal(isSupportedReferenceVideoFile({ name: 'reference.webm', type: 'video/webm' }), true);

assert.equal(isSupportedReferenceVideoFile({ name: 'reference.avi', type: 'application/octet-stream' }), false);

const jpegBlob = new Blob(['jpeg-data'], { type: 'application/octet-stream' });
const normalizedJpeg = normalizePickedMediaFile(Object.assign(jpegBlob, {
  name: '门店照片.JPG',
  lastModified: 123
}));
assert.equal(normalizedJpeg.type, 'image/jpeg', 'Android generic MIME should be inferred from a supported image extension');
assert.equal(normalizedJpeg.name, '门店照片.JPG');
assert.equal(normalizedJpeg.size, jpegBlob.size);

const alreadyTyped = new Blob(['png-data'], { type: 'image/png' });
Object.defineProperty(alreadyTyped, 'name', { value: 'photo.png' });
assert.equal(normalizePickedMediaFile(alreadyTyped), alreadyTyped, 'valid image MIME must be preserved');

const normalizedMp4 = normalizePickedMediaFile(Object.assign(
  new Blob(['video-data'], { type: '' }), { name: 'clip.mp4', lastModified: 456 }
));
assert.equal(normalizedMp4.type, 'video/mp4', 'Android generic MIME should be inferred for supported videos');


console.log('Mobile multi-file picker and Android reference-video fallback tests passed.');

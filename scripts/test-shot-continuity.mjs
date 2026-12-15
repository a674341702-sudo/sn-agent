import assert from 'node:assert/strict';
import { getShotTransitionDuration } from '../src/shot-continuity.js';

const still = { currentMediaType: 'image', nextMediaType: 'image', hasNextShot: true };
const duration = (currentRole, nextRole, extra = {}) => getShotTransitionDuration({
  ...still, currentShot: { role: currentRole }, nextShot: { role: nextRole }, ...extra
});

assert.equal(duration('房间全景', '客房环境'), 0.18,
  'shots in the same interior should use a restrained dissolve');
assert.equal(duration('门店外观', '房间全景'), 0.18,
  'venue-to-interior establishing shots should connect');
assert.equal(duration('门店外观', '周边道路'), 0.14,
  'venue-to-surroundings establishing shots should connect');
assert.equal(duration('房间全景', '客房窗景'), 0.14,
  'a room should bridge naturally into its window view');
assert.equal(duration('阳台景观', '周边道路'), 0.12,
  'a view should bridge into the wider surroundings');
assert.equal(duration('床品细节', '卫浴设施细节'), 0,
  'product and facility detail shots should retain crisp cuts');
assert.equal(getShotTransitionDuration({
  hasNextShot: true, currentShot: { role: '房间全景' }, nextShot: { role: '客房窗景' },
  currentMediaType: 'video', nextMediaType: 'image'
}), 0.12, 'mixed video/image transitions use a short source-bounded dissolve');
assert.equal(getShotTransitionDuration({
  hasNextShot: true, currentShot: { role: '菜品特写' }, nextShot: { role: '商品微距' },
  currentMediaType: 'video', nextMediaType: 'video'
}), 0, 'unrelated video scenes retain a crisp cut');
assert.equal(duration('房间全景', '客房窗景', {
  currentShot: { role: '房间全景', transition_out: 'crossfade' }
}), 0.28, 'an explicit director dissolve must retain priority');
assert.equal(duration('房间全景', '客房窗景', { hasNextShot: false }), 0,
  'the final shot must not reserve an outgoing transition');


const hotelShot = { role: '酒店客房环境' };
const stillHotel = {
  hasNextShot: true,
  currentShot: hotelShot,
  nextShot: hotelShot,
  currentMediaType: 'image',
  nextMediaType: 'image',
  currentIsHotelSpatial: true,
  nextIsHotelSpatial: true
};
assert.equal(getShotTransitionDuration(stillHotel), 0.22, '相邻客房照片保留空间柔和转场');
assert.equal(getShotTransitionDuration({ ...stillHotel, currentMediaType: 'video' }), 0.12, '视频源叠化必须限制在素材时长内');
assert.equal(getShotTransitionDuration({ ...stillHotel, nextMediaType: 'video' }), 0.12, '照片切入视频使用受限叠化');
assert.equal(getShotTransitionDuration({ ...stillHotel, currentShot: { ...hotelShot, transition_out: 'crossfade' }, currentMediaType: 'video' }), 0.12, '视频显式交叉淡化受源时长约束');
assert.equal(getShotTransitionDuration({ ...stillHotel, currentShot: { ...hotelShot, transition_out: 'crossfade' } }), 0.28, '照片显式交叉淡化保留');

console.log('Spatial shot transition continuity and source-boundary tests passed.');

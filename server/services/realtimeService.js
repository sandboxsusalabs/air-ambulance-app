let io;
function setIo(instance) { io = instance; }
function publishSafely(event, payload) {
  try {
    const publisher = require('./notificationService');
    Promise.resolve(publisher.publishFromRealtime(event, payload)).catch(() => {});
  } catch { /* Notification persistence must never block a booking or dispatch update. */ }
}
function emitNotification(userId, payload) { if (io && userId) io.to(String(userId)).emit('notification:new', payload); }
function emitToUser(userId, event, payload) { if (io && userId) io.to(String(userId)).emit(event, payload); publishSafely(event, payload); }
function emitToAdmins(event, payload) { if (io) io.to('role:admin').emit(event, payload); publishSafely(event, payload); }
module.exports = { setIo, emitToUser, emitToAdmins, emitNotification };

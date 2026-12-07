let io;
function setIo(instance) { io = instance; }
function emitToUser(userId, event, payload) { if (io && userId) io.to(String(userId)).emit(event, payload); }
function emitToAdmins(event, payload) { if (io) io.to('role:admin').emit(event, payload); }
module.exports = { setIo, emitToUser, emitToAdmins };

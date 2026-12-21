import { Server } from 'socket.io';
import { findDev, findProjectOf } from './middleware/auth.js';
import { debug } from './utils/debug.js';

// Live updates for the browser. We send only "changed", and the page then loads the data
// through the normal API. So every access check stays in one place.
export function createLive({ jwtSecret }) {
  const io = new Server({ serveClient: false, maxHttpBufferSize: 10_000 });

  // Runs for every new connection: needs the login cookie and membership of the project.
  io.use(async (socket, next) => {
    try {
      const user = await findDev(socket.handshake.headers.cookie, jwtSecret);
      if (!user) return next(new Error('Please log in'));
      const project = await findProjectOf(user.id, socket.handshake.auth.projectId);
      if (!project) return next(new Error('Project not found'));

      await socket.join(project.id);
      debug('createLive', 'user', user.id, 'watches project', project.id);
      return next();
    } catch (err) {
      console.error(err);
      return next(new Error('Something went wrong'));
    }
  });

  return { io, notify: (projectId) => io.to(projectId).emit('changed') };
}

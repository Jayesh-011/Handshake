import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api } from './api.js';

// Loads everything about one project, and loads it again when the server says it changed.
export function useProject(projectId) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const newestLoad = useRef(0);

  const reload = useCallback(async () => {
    newestLoad.current += 1;
    const thisLoad = newestLoad.current;
    const path = `/projects/${projectId}`;
    try {
      const [main, history] = await Promise.all([
        api('GET', path),
        api('GET', `${path}/contracts`),
      ]);
      // A slow old answer must not replace a newer one.
      if (thisLoad !== newestLoad.current) return;
      setData({ ...main, ...history });
      setError('');
    } catch (err) {
      if (thisLoad === newestLoad.current) setError(err.message);
    }
  }, [projectId]);

  useEffect(() => {
    reload();
    const socket = io({ auth: { projectId } });
    socket.on('connect', () => {
      setLive(true);
      reload(); // catches changes we missed while offline
    });
    socket.on('disconnect', () => setLive(false));
    socket.on('changed', reload);
    return () => socket.close();
  }, [projectId, reload]);

  return { data, error, live, reload };
}

// Tells open browser pages that a project may have changed. Also runs after a failed write,
// because a refused approval can still mark a proposal as stale.
export const notifyChange = ({ onProjectChange }) =>
  function notify(req, res, next) {
    if (req.method !== 'GET') {
      res.on('finish', () => onProjectChange(String(req.project?.id ?? req.agent.project)));
    }
    next();
  };

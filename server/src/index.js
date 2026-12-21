import mongoose from 'mongoose';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createLive } from './live.js';

const config = loadConfig();

await mongoose.connect(config.mongoUrl, { serverSelectionTimeoutMS: 5000 });
// The unique indexes protect our rules, so they must exist before the first request.
await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

const live = createLive(config);
const app = createApp({ ...config, onProjectChange: live.notify });
const server = app.listen(config.port, config.host, (err) => {
  if (err) throw err;
  console.log(`Handshake API on http://${config.host}:${config.port}`);
});
live.io.attach(server);

// Closing io also closes the HTTP server.
const stop = () => live.io.close(() => mongoose.disconnect());
process.once('SIGINT', stop);
process.once('SIGTERM', stop);

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API = 'http://127.0.0.1:4000';

// During development the page and the API share one address, so the login cookie works.
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': API, '/socket.io': { target: API, ws: true } } },
});

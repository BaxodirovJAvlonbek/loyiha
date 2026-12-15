// Separate entry point lets the existing Windows Job own the alternative demo.
process.env.HOTELOS_DEMO_TRANSPORT = 'ngrok';
await import('./manager.mjs');

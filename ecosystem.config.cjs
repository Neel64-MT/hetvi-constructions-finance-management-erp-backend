/**
 * PM2 process file for FinERP backend.
 * Usage (from backend/): pm2 start ecosystem.config.cjs
 */
module.exports = {
  apps: [
    {
      name: 'finerp-backend',
      script: 'dist/server.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      max_memory_restart: '512M',
      time: true,
      env: {
        NODE_ENV: 'production',
      },
      error_file: 'logs/pm2-error.log',
      out_file: 'logs/pm2-out.log',
      merge_logs: true,
      autorestart: true,
      max_restarts: 20,
      min_uptime: '10s',
    },
  ],
}

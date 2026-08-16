const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

try {
  console.log('Fetching secrets from Doppler...');
  const wingetDoppler = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages', 'Doppler.doppler_Microsoft.Winget.Source_8wekyb3d8bbwe', 'doppler.exe');
  const dopplerPath = fs.existsSync(wingetDoppler) ? `"${wingetDoppler}"` : 'doppler';
  const config = process.env.DOPPLER_CONFIG || 'prd';
  const stdout = execSync(`${dopplerPath} secrets --project sharemate --config ${config} --json`, { encoding: 'utf8' });
  const rawSecrets = JSON.parse(stdout);

  const secretsToPush = {};
  const allowedKeys = [
    'ADMIN_SECRET',
    'BREVO_API_KEY',
    'FROM_EMAIL',
    'FRONTEND_URL',
    'OTP_SECRET',
    'RATE_LIMIT_SALT',
    'TURNSTILE_SECRET_KEY'
  ];

  for (const key of allowedKeys) {
    if (rawSecrets[key] && rawSecrets[key].computed !== undefined) {
      secretsToPush[key] = rawSecrets[key].computed;
    }
  }

  if (Object.keys(secretsToPush).length === 0) {
    console.error('No matching secrets found to push!');
    process.exit(1);
  }

  console.log(`Found ${Object.keys(secretsToPush).length} secrets to push.`);

  const tempFilePath = path.join(__dirname, 'secrets_to_push.json');
  fs.writeFileSync(tempFilePath, JSON.stringify(secretsToPush, null, 2));

  console.log('Uploading secrets to Cloudflare Wrangler in bulk...');
  execSync('npx wrangler secret bulk secrets_to_push.json', { stdio: 'inherit', cwd: __dirname });

  console.log('Secrets uploaded successfully! Cleaning up temporary file...');
  fs.unlinkSync(tempFilePath);
  console.log('Cleanup complete.');
} catch (error) {
  console.error('An error occurred:', error.message);
  process.exit(1);
}

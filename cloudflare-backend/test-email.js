const fs = require('fs');
const https = require('https');
const path = require('path');

// Read .dev.vars file
const devVarsPath = path.join(__dirname, '.dev.vars');
if (!fs.existsSync(devVarsPath)) {
  console.error('Error: .dev.vars file not found! Please create it in the cloudflare-backend directory.');
  process.exit(1);
}

const content = fs.readFileSync(devVarsPath, 'utf8');
const env = {};
content.split('\n').forEach(line => {
  const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
  if (match) {
    let value = match[2].trim();
    // remove quotes if any
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
    env[match[1]] = value;
  }
});

const apiKey = env.BREVO_API_KEY;
const fromEmail = env.FROM_EMAIL || 'noreply@sharemate.app';

console.log('--- Testing Brevo Email Sending ---');
console.log('Loaded BREVO_API_KEY:', apiKey ? apiKey.slice(0, 15) + '...' : 'MISSING');
console.log('Loaded FROM_EMAIL:', fromEmail);

if (!apiKey) {
  console.error('Error: BREVO_API_KEY is not defined in .dev.vars!');
  process.exit(1);
}

// Extract clean email address from "Name <email@domain.com>"
const cleanSenderEmail = fromEmail.replace(/.*<(.+)>/, '$1');
console.log('Sending as clean sender email:', cleanSenderEmail);

// Recipient email for test (we will send to the sender themselves or a test address)
const recipientEmail = 'noreply.sharemate@gmail.com'; 
console.log('Sending test email to:', recipientEmail);

const postData = JSON.stringify({
  sender: {
    name: 'ShareMate Test',
    email: cleanSenderEmail,
  },
  to: [{ email: recipientEmail }],
  subject: '🔍 ShareMate Brevo API Diagnostics Test',
  htmlContent: `
    <h1>Diagnostics Test</h1>
    <p>This is a test email sent from your ShareMate local diagnostic script to verify your Brevo API credentials.</p>
    <p>If you received this, your Brevo API key is 100% active and working!</p>
  `
});

const options = {
  hostname: 'api.brevo.com',
  port: 443,
  path: '/v3/smtp/email',
  method: 'POST',
  headers: {
    'api-key': apiKey,
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(postData)
  }
};

const req = https.request(options, (res) => {
  console.log(`\nResponse Status Code: ${res.statusCode} ${res.statusMessage}`);
  
  let responseBody = '';
  res.on('data', (chunk) => {
    responseBody += chunk;
  });
  
  res.on('end', () => {
    console.log('\n--- Response Body ---');
    console.log(responseBody);
    console.log('---------------------');
    
    if (res.statusCode === 201 || res.statusCode === 200) {
      console.log('\n✅ SUCCESS! Email sent successfully via Brevo.');
    } else {
      console.error('\n❌ FAILED! Brevo API returned an error.');
      try {
        const parsed = JSON.parse(responseBody);
        if (parsed.code === 'unauthorized_sender') {
          console.error('\n👉 EXPLANATION: The sender email is not authorized. You must add and verify this sender email in your Brevo dashboard under Senders & Domains!');
        } else if (parsed.code === 'invalid_parameter') {
          console.error('\n👉 EXPLANATION: One of your parameters is invalid, likely the sender email is unverified.');
        } else if (parsed.message && parsed.message.includes('Key not found')) {
          console.error('\n👉 EXPLANATION: Your API Key is invalid or expired. Please check your Brevo dashboard SMTP & API Keys page!');
        }
      } catch (e) {}
    }
  });
});

req.on('error', (e) => {
  console.error(`\n❌ Network Error connecting to Brevo: ${e.message}`);
});

req.write(postData);
req.end();

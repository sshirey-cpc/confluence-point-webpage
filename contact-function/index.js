const functions = require('@google-cloud/functions-framework');
const { Firestore } = require('@google-cloud/firestore');
const { BigQuery } = require('@google-cloud/bigquery');
const { google } = require('googleapis');

const firestore = new Firestore();
const bigquery = new BigQuery();

// Email configuration
const RECIPIENT_EMAIL = 'sshirey@confluencepointconsulting.com';
const SENDER_EMAIL = 'sshirey@confluencepointconsulting.com';

// BigQuery configuration
const BQ_DATASET = 'contact_forms';
const BQ_TABLE = 'submissions';

// Rate limit: max 1 submission per email per 5 minutes
const RATE_LIMIT_MINUTES = 5;

// Field length limits
const FIELD_LIMITS = {
  firstName: 100,
  lastName: 100,
  email: 254,
  subject: 200,
  message: 5000
};

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function stripHtmlTags(str) {
  return str.replace(/<[^>]*>/g, '');
}

function sanitizeField(value, maxLength) {
  if (typeof value !== 'string') return '';
  return stripHtmlTags(value).trim().slice(0, maxLength);
}

async function checkRateLimit(email) {
  const cutoff = new Date(Date.now() - RATE_LIMIT_MINUTES * 60 * 1000);
  const snapshot = await firestore
    .collection('contact-submissions')
    .where('email', '==', email)
    .where('submittedAt', '>=', cutoff.toISOString())
    .limit(1)
    .get();
  return !snapshot.empty;
}

function getGmailAuth() {
  const credentials = require('./service-account-key.json');
  return new google.auth.JWT({
    email: credentials.client_email,
    key: credentials.private_key,
    scopes: ['https://www.googleapis.com/auth/gmail.send'],
    subject: SENDER_EMAIL
  });
}

function encodeEmail(rawEmail) {
  return Buffer.from(rawEmail)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function sendNotificationEmail(gmail, formData) {
  const subject = formData.subject
    ? `Contact Form: ${formData.subject}`
    : `Contact Form Submission from ${formData.firstName} ${formData.lastName}`;

  const emailBody = `
New contact form submission from confluencepointconsulting.com

Name: ${formData.firstName} ${formData.lastName}
Email: ${formData.email}
Subject: ${formData.subject || 'Not provided'}

Message:
${formData.message}

---
Submitted at: ${new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' })}
  `.trim();

  const emailLines = [
    `From: ${SENDER_EMAIL}`,
    `To: ${RECIPIENT_EMAIL}`,
    `Reply-To: ${formData.email}`,
    `Subject: ${subject}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    emailBody
  ];

  await gmail.users.messages.send({
    userId: 'me',
    requestBody: { raw: encodeEmail(emailLines.join('\r\n')) }
  });
}

async function sendAutoReply(gmail, formData) {
  const htmlBody = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#f5f8f7;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f8f7;padding:40px 20px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.06);">
        <!-- Header -->
        <tr><td style="background-color:#1a2744;padding:32px 40px;text-align:center;">
          <img src="https://www.confluencepointconsulting.com/logo-light.png" alt="Confluence Point Consulting" width="60" height="60" style="display:block;margin:0 auto 12px;">
          <div style="color:#ffffff;font-size:20px;font-weight:600;letter-spacing:0.5px;">Confluence Point Consulting</div>
        </td></tr>
        <!-- Body -->
        <tr><td style="padding:40px;">
          <p style="color:#2c2c2c;font-size:16px;line-height:1.7;margin:0 0 20px;">Hi ${formData.firstName},</p>
          <p style="color:#2c2c2c;font-size:16px;line-height:1.7;margin:0 0 20px;">Thank you for connecting with us! We're excited to learn more about your work and how we might help. Expect to hear from us shortly!</p>
          <p style="color:#2c2c2c;font-size:16px;line-height:1.7;margin:0;">Warm regards,</p>
          <p style="color:#2c2c2c;font-size:16px;line-height:1.7;margin:4px 0 0;font-weight:600;">Scott Shirey</p>
          <p style="color:#6b6b6b;font-size:14px;line-height:1.5;margin:2px 0 0;">Managing Partner, Confluence Point Consulting</p>
        </td></tr>
        <!-- Divider -->
        <tr><td style="padding:0 40px;"><div style="height:1px;background-color:#e8eded;"></div></td></tr>
        <!-- Footer -->
        <tr><td style="padding:24px 40px;text-align:center;">
          <a href="https://www.confluencepointconsulting.com" style="color:#2dbf90;font-size:13px;text-decoration:none;">confluencepointconsulting.com</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`.trim();

  const emailLines = [
    `From: Confluence Point Consulting <${SENDER_EMAIL}>`,
    `To: ${formData.email}`,
    `Subject: Thank you for reaching out!`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=utf-8',
    '',
    htmlBody
  ];

  await gmail.users.messages.send({
    userId: 'me',
    requestBody: { raw: encodeEmail(emailLines.join('\r\n')) }
  });
}

async function sendEmails(formData) {
  const auth = getGmailAuth();
  const gmail = google.gmail({ version: 'v1', auth });

  // Send notification to Scott
  await sendNotificationEmail(gmail, formData);

  // Send branded auto-reply to the submitter
  await sendAutoReply(gmail, formData);
}

async function insertIntoBigQuery(submission) {
  const row = {
    id: submission.id,
    firstName: submission.firstName,
    lastName: submission.lastName,
    email: submission.email,
    subject: submission.subject || '',
    message: submission.message,
    submittedAt: bigquery.timestamp(new Date()),
    emailSent: submission.emailSent
  };

  await bigquery.dataset(BQ_DATASET).table(BQ_TABLE).insert([row]);
}

functions.http('contactForm', async (req, res) => {
  // CORS headers - allow all domain variants
  const allowedOrigins = [
    'http://confluencepointconsulting.com',
    'https://confluencepointconsulting.com',
    'http://www.confluencepointconsulting.com',
    'https://www.confluencepointconsulting.com'
  ];
  const origin = req.headers.origin;
  if (allowedOrigins.includes(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
  } else {
    res.set('Access-Control-Allow-Origin', 'https://www.confluencepointconsulting.com');
  }
  res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    // Honeypot check — if the hidden field is filled, silently reject
    if (req.body.company) {
      // Return success to not tip off bots
      res.status(200).json({ success: true, message: 'Message sent successfully' });
      return;
    }

    // Sanitize and validate inputs
    const firstName = sanitizeField(req.body.firstName, FIELD_LIMITS.firstName);
    const lastName = sanitizeField(req.body.lastName, FIELD_LIMITS.lastName);
    const email = sanitizeField(req.body.email, FIELD_LIMITS.email);
    const subject = sanitizeField(req.body.subject || '', FIELD_LIMITS.subject);
    const message = sanitizeField(req.body.message, FIELD_LIMITS.message);

    if (!firstName || !lastName || !email || !message) {
      res.status(400).json({ error: 'Missing required fields' });
      return;
    }

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Invalid email address' });
      return;
    }

    // Rate limit check
    const isRateLimited = await checkRateLimit(email);
    if (isRateLimited) {
      res.status(429).json({ error: 'Please wait a few minutes before submitting again.' });
      return;
    }

    // Store the submission in Firestore
    const submission = {
      firstName,
      lastName,
      email,
      subject,
      message,
      submittedAt: new Date().toISOString(),
      read: false,
      emailSent: false
    };

    const docRef = await firestore.collection('contact-submissions').add(submission);
    submission.id = docRef.id;

    // Send notification to Scott + auto-reply to submitter
    try {
      await sendEmails({ firstName, lastName, email, subject, message });
      await docRef.update({ emailSent: true });
      submission.emailSent = true;
      console.log('Emails sent successfully for submission:', docRef.id);
    } catch (emailError) {
      console.error('Failed to send emails:', emailError.message);
    }

    // Insert into BigQuery
    try {
      await insertIntoBigQuery(submission);
      console.log('Submission inserted into BigQuery:', docRef.id);
    } catch (bqError) {
      console.error('Failed to insert into BigQuery:', bqError.message);
    }

    console.log('Contact form submission stored:', { firstName, lastName, email, subject });

    res.status(200).json({ success: true, message: 'Message sent successfully' });
  } catch (error) {
    console.error('Error storing submission:', error);
    res.status(500).json({ error: 'Failed to send message. Please try again.' });
  }
});

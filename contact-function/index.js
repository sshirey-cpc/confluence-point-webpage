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

async function sendEmail(formData) {
  // Load service account credentials
  const credentials = require('./service-account-key.json');

  // Create JWT client with domain-wide delegation
  const auth = new google.auth.JWT({
    email: credentials.client_email,
    key: credentials.private_key,
    scopes: ['https://www.googleapis.com/auth/gmail.send'],
    subject: SENDER_EMAIL // Impersonate this user
  });

  const gmail = google.gmail({ version: 'v1', auth });

  // Build the email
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

  // Create the email in RFC 2822 format
  const emailLines = [
    `From: ${SENDER_EMAIL}`,
    `To: ${RECIPIENT_EMAIL}`,
    `Reply-To: ${formData.email}`,
    `Subject: ${subject}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    emailBody
  ];

  const email = emailLines.join('\r\n');

  // Encode to base64url
  const encodedEmail = Buffer.from(email)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  // Send the email
  await gmail.users.messages.send({
    userId: 'me',
    requestBody: {
      raw: encodedEmail
    }
  });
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
    const { firstName, lastName, email, subject, message } = req.body;

    if (!firstName || !lastName || !email || !message) {
      res.status(400).json({ error: 'Missing required fields' });
      return;
    }

    // Store the submission in Firestore
    const submission = {
      firstName,
      lastName,
      email,
      subject: subject || '',
      message,
      submittedAt: new Date().toISOString(),
      read: false,
      emailSent: false
    };

    const docRef = await firestore.collection('contact-submissions').add(submission);
    submission.id = docRef.id;

    // Send email notification
    try {
      await sendEmail({ firstName, lastName, email, subject, message });
      await docRef.update({ emailSent: true });
      submission.emailSent = true;
      console.log('Email sent successfully for submission:', docRef.id);
    } catch (emailError) {
      console.error('Failed to send email:', emailError.message);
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

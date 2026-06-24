'use strict';

// Pluggable mailer. In development there is no SMTP server, so invites are
// "delivered" by logging the link to the server console; the link is also
// returned by the API so the Admin can copy/share it from the UI.
//
// To send real email, install a provider (e.g. `nodemailer`) and implement the
// transport inside `deliver()` below — the rest of the app is unchanged.

async function deliver({ to, subject, text }) {
  // --- Real SMTP integration point ---------------------------------------
  // const nodemailer = require('nodemailer');
  // const transport = nodemailer.createTransport({ ...process.env... });
  // await transport.sendMail({ from: process.env.MAIL_FROM, to, subject, text });
  // -----------------------------------------------------------------------
  console.log('\n----- [email] -------------------------------------------');
  console.log(`To:      ${to}`);
  console.log(`Subject: ${subject}`);
  console.log(text);
  console.log('---------------------------------------------------------\n');
}

async function sendInviteEmail({ to, companyName, role, acceptUrl, invitedBy }) {
  const subject = `You're invited to join ${companyName} on TaskFlow`;
  const text =
    `${invitedBy || 'An admin'} has invited you to join "${companyName}" as ${role}.\n\n` +
    `Accept your invitation here:\n${acceptUrl}\n\n` +
    `If you weren't expecting this, you can ignore this email.`;
  await deliver({ to, subject, text });
}

module.exports = { sendInviteEmail };

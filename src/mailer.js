'use strict';

// Pluggable mailer. In development there is no SMTP server, so invites are
// "delivered" by logging the link to the server console; the link is also
// returned by the API so the Admin can copy/share it from the UI.
//
// To send real email, install a provider (e.g. `nodemailer`) and implement the
// transport inside `deliver()` below — the rest of the app is unchanged.

const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

async function deliver({ to, subject, text }) {
  const info = await transporter.sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject,
    text
  });

  console.log("Email sent:", info.messageId);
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

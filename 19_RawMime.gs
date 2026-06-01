/**
 * 19_RawMime.gs
 *
 * Raw RFC822 message construction and Gmail Advanced Service send/draft helpers.
 *
 * Used to send and draft emails with proper threading (explicit To, In-Reply-To,
 * References, threadId) — replaces GmailApp.sendEmail / message.reply for follow-ups.
 *
 * Body uses Content-Transfer-Encoding: 8bit so Gmail's draft compose UI renders
 * the HTML correctly. The outer base64url for the API call is unchanged.
 *
 * Public:
 *   buildRawRfc822_(opts)              -> base64url string for Gmail API
 *   sendRawAndThread_({raw, threadId}) -> {id, threadId, labelIds}
 *   createDraftRawAndThread_(opts)     -> {id, message: {id, threadId, labelIds}}
 *   normalizeReplySubject_(subject)    -> string
 *   encodeRfc2047_(text)               -> string
 *   getMessageIdHeader_(internalId)    -> {messageId, threadId}
 */

/**
 * Strip repeated Re:/Fwd: prefixes from a subject and prepend a single "Re: ".
 * Idempotent: "Re: Re: Fwd: Hello" -> "Re: Hello"; "Hello" -> "Re: Hello".
 */
function normalizeReplySubject_(subject) {
  if (!subject) return "Re: ";
  var stripped = String(subject).replace(/^(\s*(Re|RE|re|Fwd|FW|FWD|Fw|fwd|fw)\s*:\s*)+/i, "");
  return "Re: " + stripped;
}

/**
 * RFC 2047 encode a header value if it contains non-ASCII characters.
 * Returns "=?UTF-8?B?<base64>?=" form, or the input unchanged if pure printable ASCII.
 */
function encodeRfc2047_(text) {
  if (!text) return "";
  if (/^[\x20-\x7E]*$/.test(text)) return text;
  var bytes = Utilities.newBlob(text).getBytes();
  var b64 = Utilities.base64Encode(bytes);
  return "=?UTF-8?B?" + b64 + "?=";
}

/**
 * Encode a From display name for use in a "From:" header. Applies RFC 2047 if
 * non-ASCII; otherwise wraps in quotes when the name contains specials.
 */
function encodeDisplayName_(name) {
  if (!name) return "";
  var encoded = encodeRfc2047_(name);
  if (encoded !== name) return encoded;
  if (/[",@<>()\[\]:;]/.test(name)) {
    return '"' + name.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  }
  return name;
}

/**
 * Generate a unique multipart MIME boundary string.
 */
function generateBoundary_() {
  return "----=_SoS_" + Utilities.getUuid().replace(/-/g, "");
}

/**
 * Strip HTML to a basic plain-text approximation for the text/plain alternative.
 * Gmail's draft compose UI expects multipart/alternative for threaded drafts, so
 * even a rough text version is better than no text/plain part at all.
 */
function htmlToPlainText_(html) {
  if (!html) return "";
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<meta[^>]*>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/h[1-6]>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Wrap a base64 string into 76-char lines (RFC 2045).
 */
function wrapBase64_(b64, eol) {
  var lines = [];
  for (var pos = 0; pos < b64.length; pos += 76) {
    lines.push(b64.substring(pos, pos + 76));
  }
  return lines.join(eol);
}

/**
 * Escape a filename for use inside a quoted-string parameter (Content-Type name=,
 * Content-Disposition filename=). Backslashes and quotes only.
 */
function escapeMimeFilename_(name) {
  if (!name) return "";
  return String(name).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Generate a unique RFC822 Message-ID for a given sender. Format: <uuid@domain>
 * where the domain is the sender's email domain (or mail.gmail.com if absent).
 *
 * Generating our own Message-ID is critical because Gmail rewrites the
 * Message-ID on the delivered copy when it transforms the message (e.g.,
 * extracting data: URIs into multipart/related). The Sent-folder copy keeps
 * one ID, the recipient's copy gets another, and recipient threading via
 * In-Reply-To breaks. Setting our own ID makes both copies carry the same
 * value — Gmail honors a caller-supplied Message-ID.
 */
function generateMessageId_(senderEmail) {
  var domain = (senderEmail && senderEmail.indexOf("@") > -1)
    ? senderEmail.split("@")[1]
    : "mail.gmail.com";
  return "<sos-" + Utilities.getUuid() + "@" + domain + ">";
}

/**
 * Build a raw RFC822 message and return it base64url-encoded for the Gmail API.
 *
 * opts:
 *   from         (string, required) sender email
 *   fromName     (string, optional) sender display name
 *   to           (string, required) recipient email
 *   cc           (string, optional) comma-separated CC list
 *   subject      (string, required) subject line
 *   htmlBody     (string, required) HTML body
 *   attachments  (Blob[], optional) blob attachments
 *   inReplyTo    (string, optional) RFC822 Message-ID being replied to ("<id@host>")
 *   references   (string, optional) References header value (defaults to inReplyTo)
 *   messageId    (string, optional) Message-ID for this message ("<id@host>"). If
 *                omitted, one is auto-generated from the sender domain. Callers
 *                should pass an explicit value when they need to store it for
 *                later use (e.g., Step 1 sends so follow-ups can reference it).
 */
function buildRawRfc822_(opts) {
  var CRLF = "\r\n";
  var headers = [];

  var fromName = opts.fromName ? encodeDisplayName_(opts.fromName) : "";
  if (fromName) {
    headers.push("From: " + fromName + " <" + opts.from + ">");
  } else {
    headers.push("From: " + opts.from);
  }
  headers.push("To: " + opts.to);
  if (opts.cc && String(opts.cc).trim()) {
    headers.push("Cc: " + String(opts.cc).trim());
  }
  headers.push("Subject: " + encodeRfc2047_(opts.subject || ""));
  if (opts.inReplyTo) {
    headers.push("In-Reply-To: " + opts.inReplyTo);
    headers.push("References: " + (opts.references || opts.inReplyTo));
  }
  // Only include Message-ID if the caller explicitly supplied one. Gmail
  // Workspace's MTA rewrites the Message-ID on outbound delivery regardless of
  // whether we set one, so auto-generating ours is pointless and wastes bytes.
  // Callers can still supply opts.messageId for diagnostics or non-Workspace
  // accounts where the supplied ID may survive.
  if (opts.messageId) {
    headers.push("Message-ID: " + opts.messageId);
  }
  headers.push("MIME-Version: 1.0");

  var attachments = opts.attachments || [];
  var htmlBody = opts.htmlBody || "";
  var plainBody = htmlToPlainText_(htmlBody);

  // Build the body as multipart/alternative (text/plain + text/html). Gmail's
  // draft compose UI parses threaded drafts more reliably when the body matches
  // the multipart/alternative shape Gmail itself produces.
  var altBoundary = generateBoundary_();
  var altParts = [];
  altParts.push("--" + altBoundary);
  altParts.push('Content-Type: text/plain; charset="UTF-8"');
  altParts.push("Content-Transfer-Encoding: 8bit");
  altParts.push("");
  altParts.push(plainBody);
  altParts.push("--" + altBoundary);
  altParts.push('Content-Type: text/html; charset="UTF-8"');
  altParts.push("Content-Transfer-Encoding: 8bit");
  altParts.push("");
  altParts.push(htmlBody);
  altParts.push("--" + altBoundary + "--");
  var altBlock = altParts.join(CRLF);

  var raw;

  if (attachments.length === 0) {
    headers.push('Content-Type: multipart/alternative; boundary="' + altBoundary + '"');
    raw = headers.join(CRLF) + CRLF + CRLF + altBlock;
  } else {
    var mixedBoundary = generateBoundary_();
    headers.push('Content-Type: multipart/mixed; boundary="' + mixedBoundary + '"');

    var parts = [];
    parts.push("--" + mixedBoundary);
    parts.push('Content-Type: multipart/alternative; boundary="' + altBoundary + '"');
    parts.push("");
    parts.push(altBlock);

    for (var i = 0; i < attachments.length; i++) {
      var blob = attachments[i];
      var name = escapeMimeFilename_(blob.getName() || ("attachment-" + (i + 1)));
      var contentType = blob.getContentType() || "application/octet-stream";
      var b64 = Utilities.base64Encode(blob.getBytes());
      var wrapped = wrapBase64_(b64, CRLF);

      parts.push("--" + mixedBoundary);
      parts.push("Content-Type: " + contentType + '; name="' + name + '"');
      parts.push("Content-Transfer-Encoding: base64");
      parts.push('Content-Disposition: attachment; filename="' + name + '"');
      parts.push("");
      parts.push(wrapped);
    }

    parts.push("--" + mixedBoundary + "--");
    raw = headers.join(CRLF) + CRLF + CRLF + parts.join(CRLF);
  }

  return Utilities.base64EncodeWebSafe(Utilities.newBlob(raw).getBytes());
}

/**
 * Send a raw email via Gmail Advanced Service. If threadId is provided, the
 * message is added to that thread.
 */
function sendRawAndThread_(opts) {
  var resource = { raw: opts.raw };
  if (opts.threadId) resource.threadId = opts.threadId;
  return Gmail.Users.Messages.send(resource, "me");
}

/**
 * Create a draft via Gmail Advanced Service. If threadId is provided, the draft
 * is bound to that thread — Gmail preserves threading when the user clicks Send.
 */
function createDraftRawAndThread_(opts) {
  var resource = { message: { raw: opts.raw } };
  if (opts.threadId) resource.message.threadId = opts.threadId;
  return Gmail.Users.Drafts.create(resource, "me");
}

/**
 * Look up the RFC822 Message-ID header and threadId of a Gmail message by its
 * internal message id. Returns {messageId, threadId} (empty strings on failure).
 *
 * Used to backfill threading state for legacy contacts whose RFC822 Message-ID
 * was not captured at send time.
 */
function getMessageIdHeader_(internalMessageId) {
  if (!internalMessageId) return { messageId: "", threadId: "" };
  try {
    var meta = Gmail.Users.Messages.get("me", internalMessageId, {
      format: "metadata",
      metadataHeaders: ["Message-ID"]
    });
    var headers = (meta && meta.payload && meta.payload.headers) || [];
    return {
      messageId: getHeader_(headers, "Message-ID") || "",
      threadId: (meta && meta.threadId) || ""
    };
  } catch (err) {
    console.warn("getMessageIdHeader_: lookup failed for " + internalMessageId + ": " + err.message);
    return { messageId: "", threadId: "" };
  }
}

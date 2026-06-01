/**
 * FILE: Gmail Labeling Operations
 * 
 * PURPOSE:
 * Handles batch labeling of Gmail threads with priority and sequence labels.
 * Processes contacts synchronously in chunks (50 per button click) and automatically
 * via dailyMaintenance overnight. No separate triggers needed.
 * 
 * KEY FUNCTIONS:
 * - startLabelingProcess() - Button handler, labels 50 contacts per click
 * - processLabelingBatch() - Core labeling logic shared by button and daily trigger
 * - getOrCreateLabel() - Gmail label creation/retrieval
 * 
 * DEPENDENCIES:
 * - 01_Config.gs: CONTACT_COLS, CONFIG
 * - 03_Database.gs: logAction
 * - 04_ContactData.gs: getAllContactsData
 * 
 * @version 3.0
 */

/* ======================== BATCH LABELING PROCESS ======================== */

/**
 * Button handler for "Find & Label Sent Emails".
 * Processes up to 50 unlabeled contacts synchronously per click.
 * Remaining contacts are picked up on the next click or by dailyMaintenance overnight.
 */
function startLabelingProcess() {
  // Clean up legacy properties from the old trigger-based system
  const userProperties = PropertiesService.getUserProperties();
  userProperties.deleteProperty('labeling_emailsToProcess');
  userProperties.deleteProperty('labeling_currentIndex');

  const result = processLabelingBatch(50, 20 * 1000);

  if (result.total === 0) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText("All contacts have already been labeled. Nothing to do!"))
      .build();
  }

  logAction("Batch Labeling", `Labeled ${result.labeled}/${result.total}. Scanned ${result.scanned}, skipped ${result.skipped} (no sent thread match).`);

  const remaining = result.total - result.labeled;
  let message;
  if (result.labeled === 0) {
    message = `No sent Step 1 thread matches yet. Scanned ${result.scanned}, skipped ${result.skipped}.`;
  } else if (remaining <= 0) {
    message = `Done! Labeled ${result.labeled}. Scanned ${result.scanned}, skipped ${result.skipped}.`;
  } else {
    message = `Labeled ${result.labeled}. ${remaining} remaining. Scanned ${result.scanned}, skipped ${result.skipped}.`;
  }

  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(message))
    .build();
}

/**
 * Core labeling engine shared by the button handler and dailyMaintenance.
 * Scans for unlabeled contacts, finds their Gmail threads, and applies
 * priority + sequence labels.
 * 
 * @param {number} batchSize - Max contacts to process in this run
 * @param {number} timeLimitMs - Time guard in milliseconds to avoid timeouts
 * @returns {{ labeled: number, total: number, scanned: number, skipped: number }}
 */
function processLabelingBatch(batchSize, timeLimitMs) {
  const allContacts = getAllContactsData();
  const unlabeledContacts = allContacts.filter(c => c.labeled !== 'Yes' && c.step1Subject);

  if (unlabeledContacts.length === 0) {
    return { labeled: 0, total: 0, scanned: 0, skipped: 0 };
  }

  const startTime = new Date();
  const userEmailLower = Session.getActiveUser().getEmail().toLowerCase();
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  const contactsSheet = SpreadsheetApp.openById(spreadsheetId).getSheetByName(CONFIG.CONTACTS_SHEET_NAME);

  const highPriorityLabel = getOrCreateLabel("Priority: High 🔥");
  const mediumPriorityLabel = getOrCreateLabel("Priority: Medium 🟠");
  const lowPriorityLabel = getOrCreateLabel("Priority: Low ⚪");

  let updatesForSheet = {};
  let labeledCount = 0;
  let scannedCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < unlabeledContacts.length; i++) {
    if (new Date() - startTime > timeLimitMs) break;
    if (labeledCount >= batchSize) break;

    const contact = unlabeledContacts[i];
    scannedCount++;

    try {
      const thread = findThreadForLabeling_(contact, userEmailLower);
      if (!thread) {
        skippedCount++;
        continue;
      }

      const threadId = thread.getId();
      if (!updatesForSheet[contact.rowIndex]) updatesForSheet[contact.rowIndex] = {};
      if (!contact.threadId || contact.threadId !== threadId) {
        updatesForSheet[contact.rowIndex][CONTACT_COLS.THREAD_ID + 1] = threadId;
      }

      let priorityLabelToApply = null;
      if (contact.priority === "High" && highPriorityLabel) priorityLabelToApply = highPriorityLabel;
      else if (contact.priority === "Medium" && mediumPriorityLabel) priorityLabelToApply = mediumPriorityLabel;
      else if (contact.priority === "Low" && lowPriorityLabel) priorityLabelToApply = lowPriorityLabel;

      if (priorityLabelToApply) {
        thread.addLabel(priorityLabelToApply);
      }

      if (contact.sequence) {
        const sequenceLabelName = "Seq: " + contact.sequence;
        const sequenceLabel = getOrCreateLabel(sequenceLabelName);
        if (sequenceLabel) {
          thread.addLabel(sequenceLabel);
        }
      }
      updatesForSheet[contact.rowIndex][CONTACT_COLS.LABELED + 1] = 'Yes';
      labeledCount++;
    } catch (e) {
      console.error(`Error processing ${contact.email}: ${e}`);
    }
  }

  if (Object.keys(updatesForSheet).length > 0) {
    for (const rowIndex in updatesForSheet) {
      for (const colIndex in updatesForSheet[rowIndex]) {
        contactsSheet.getRange(parseInt(rowIndex), parseInt(colIndex)).setValue(updatesForSheet[rowIndex][colIndex]);
      }
    }
    SpreadsheetApp.flush();
  }

  return { labeled: labeledCount, total: unlabeledContacts.length, scanned: scannedCount, skipped: skippedCount };
}

/**
 * Finds the best matching sent thread for a contact.
 * Tries threadId first, then exact-subject search, then date-window fallback.
 *
 * @param {Object} contact
 * @param {string} userEmailLower
 * @returns {GmailThread|null}
 */
function findThreadForLabeling_(contact, userEmailLower) {
  if (!contact || !contact.email) return null;

  if (contact.threadId) {
    try {
      const existingThread = GmailApp.getThreadById(contact.threadId);
      if (existingThread) return existingThread;
    } catch (e) {
      // Stored thread ID may be stale; continue with search.
    }
  }

  // Gmail internal message ID is subject-change proof — try it before the
  // subject query, which silently fails when a subject was edited in Gmail.
  if (contact.step1SentMessageId) {
    try {
      const msg = GmailApp.getMessageById(contact.step1SentMessageId);
      if (msg) return msg.getThread();
    } catch (e) {
      // Stale message id; continue with subject search.
    }
  }

  if (contact.step1Subject) {
    const searchSubject = contact.step1Subject.replace(/"/g, '\\"').replace(/\|/g, ' ');
    const subjectQuery = `to:(${contact.email}) in:sent subject:("${searchSubject}")`;
    const subjectThreads = GmailApp.search(subjectQuery, 0, 10);
    const exactSubjectThread = findExactSubjectThreadMatch_(subjectThreads, contact);
    if (exactSubjectThread) return exactSubjectThread;
  }

  if (contact.lastEmailDate) {
    const emailDate = new Date(contact.lastEmailDate);
    if (!isNaN(emailDate)) {
      const windowStart = new Date(emailDate);
      windowStart.setDate(windowStart.getDate() - 1);
      const windowEnd = new Date(emailDate);
      windowEnd.setDate(windowEnd.getDate() + 2);

      const startStr = Utilities.formatDate(windowStart, Session.getScriptTimeZone(), "yyyy/MM/dd");
      const endStr = Utilities.formatDate(windowEnd, Session.getScriptTimeZone(), "yyyy/MM/dd");
      const fallbackQuery = `from:me to:(${contact.email}) in:sent after:${startStr} before:${endStr}`;
      const fallbackThreads = GmailApp.search(fallbackQuery, 0, 10);
      return findClosestSentThreadByDate_(fallbackThreads, contact.email, emailDate, userEmailLower);
    }
  }

  return null;
}

/**
 * Finds thread where a sent message exactly matches stored Step 1 subject for the contact.
 */
function findExactSubjectThreadMatch_(threads, contact) {
  const contactEmailLower = contact.email.toLowerCase();
  for (const thread of threads) {
    const messages = thread.getMessages();
    for (const message of messages) {
      if (message.isDraft()) continue;
      const toHeader = message.getTo().toLowerCase();
      if (toHeader.includes(contactEmailLower) && message.getSubject() === contact.step1Subject) {
        return thread;
      }
    }
  }
  return null;
}

/**
 * Finds best sent thread by nearest send timestamp around lastEmailDate.
 */
function findClosestSentThreadByDate_(threads, contactEmail, targetDate, userEmailLower) {
  const contactEmailLower = String(contactEmail).toLowerCase();
  let bestThread = null;
  let closestTimeDiff = Infinity;

  for (const thread of threads) {
    const messages = thread.getMessages();
    for (const message of messages) {
      if (message.isDraft()) continue;
      const fromHeader = message.getFrom().toLowerCase();
      const toHeader = message.getTo().toLowerCase();
      if (!fromHeader.includes(userEmailLower)) continue;
      if (!toHeader.includes(contactEmailLower)) continue;

      const timeDiff = Math.abs(message.getDate() - targetDate);
      if (timeDiff < closestTimeDiff) {
        closestTimeDiff = timeDiff;
        bestThread = thread;
      }
    }
  }

  return bestThread;
}

/* ======================== LABEL HELPERS ======================== */

/**
 * Gets a Gmail label by name, creating it if it doesn't exist.
 */
function getOrCreateLabel(labelName) {
  try {
    let label = GmailApp.getUserLabelByName(labelName);
    if (!label) {
      label = GmailApp.createLabel(labelName);
    }
    return label;
  } catch (error) {
    console.error("Error getting or creating label '" + labelName + "': " + error);
    return null;
  }
}

/**
 * FILE: Analytics and Reporting
 * 
 * PURPOSE:
 * Provides comprehensive analytics for email campaigns including:
 * - Emails sent today view
 * - Reply tracking and detection
 * - Sequence performance metrics
 * - Template effectiveness analytics
 * - Daily maintenance (thread validation + reply detection)
 * 
 * KEY FUNCTIONS:
 * - buildAnalyticsHubCard() - Main analytics navigation
 * - buildTodaysSentEmailsCard() - View emails sent today
 * - buildReplyTrackingCard() - Check and view replies
 * - buildSequenceAnalyticsCard() - Sequence performance metrics
 * - checkForReplies() - Scan for new replies
 * - dailyMaintenance() - Master daily trigger (4:30 AM) combining:
 *     - Thread pre-validation for Step 2+ contacts
 *     - Reply detection for all contacts
 * - runThreadPreValidation() - Finds message IDs, handles changed subjects
 * 
 * DEPENDENCIES:
 * - 01_Config.gs: CONFIG, CONTACT_COLS
 * - 03_Database.gs: logAction
 * - 04_ContactData.gs: getAllContactsData
 * - 06_SequenceData.gs: getAvailableSequences, getSequenceStepCount
 * - 17_Utilities.gs: addPaginationButtons, createNotification
 * 
 * @version 2.5
 */

/* ======================== ANALYTICS HUB ======================== */

/**
 * Main Analytics hub card - entry point for all analytics features
 */
function buildAnalyticsHubCard(e) {
  const card = CardService.newCardBuilder();

  card.setHeader(CardService.newCardHeader()
      .setTitle("📊 Analytics")
      .setSubtitle("Campaign performance & insights")
      .setImageUrl("https://www.gstatic.com/images/icons/material/system/1x/analytics_black_48dp.png"));

  // --- Quick Stats Summary Section ---
  const summarySection = CardService.newCardSection()
      .setHeader("Quick Summary");

  const stats = getAnalyticsSummary();
  
  summarySection.addWidget(CardService.newKeyValue()
      .setTopLabel("Emails Sent Today")
      .setContent(stats.emailsSentToday.toString())
      .setBottomLabel(stats.companiesContactedToday + " companies contacted"));

  summarySection.addWidget(CardService.newKeyValue()
      .setTopLabel("Total Replies Received")
      .setContent(stats.totalReplies.toString())
      .setBottomLabel("Overall reply rate: " + stats.overallReplyRate + "%"));

  summarySection.addWidget(CardService.newKeyValue()
      .setTopLabel("Active Sequences")
      .setContent(stats.activeSequences.toString())
      .setBottomLabel(stats.totalEmailsSent + " total emails sent"));

  card.addSection(summarySection);

  // --- Analytics Navigation Section ---
  const navSection = CardService.newCardSection()
      .setHeader("Analytics Views");

  navSection.addWidget(CardService.newTextButton()
      .setText("📤 Emails Sent Today")
      .setOnClickAction(CardService.newAction()
          .setFunctionName("buildTodaysSentEmailsCard")
          .setParameters({page: '1'})));

  navSection.addWidget(CardService.newTextButton()
      .setText("💬 Reply Tracking")
      .setOnClickAction(CardService.newAction()
          .setFunctionName("buildReplyTrackingCard")
          .setParameters({page: '1'})));

  navSection.addWidget(CardService.newTextButton()
      .setText("📈 Sequence Performance")
      .setOnClickAction(CardService.newAction()
          .setFunctionName("buildSequenceAnalyticsCard")));

  navSection.addWidget(CardService.newTextButton()
      .setText("📋 Template Effectiveness")
      .setOnClickAction(CardService.newAction()
          .setFunctionName("buildTemplateAnalyticsCard")));

  card.addSection(navSection);

  // --- Reply Check Actions Section ---
  const actionsSection = CardService.newCardSection()
      .setHeader("Reply Detection");

  actionsSection.addWidget(CardService.newTextParagraph()
      .setText("Reply detection runs automatically at 4:30 AM daily. Use the button below for an immediate scan."));

  actionsSection.addWidget(CardService.newButtonSet()
      .addButton(CardService.newTextButton()
          .setText("🔍 Check for Replies Now")
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOnClickAction(CardService.newAction()
              .setFunctionName("runManualReplyCheck"))));

  card.addSection(actionsSection);

  // Fixed footer navigation (persistent at bottom)
  const fixedFooter = CardService.newFixedFooter()
      .setPrimaryButton(CardService.newTextButton()
          .setText("← Main Menu")
          .setOnClickAction(CardService.newAction()
              .setFunctionName("buildAddOn")));
  card.setFixedFooter(fixedFooter);

  return card.build();
}

/* ======================== ANALYTICS SUMMARY DATA ======================== */

/**
 * Gets summary statistics for the analytics hub
 */
function getAnalyticsSummary() {
  const allContacts = getAllContactsData();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  let emailsSentToday = 0;
  let companiesContactedToday = new Set();
  let totalReplies = 0;
  let totalEmailsSent = 0;

  for (const contact of allContacts) {
    // Count emails sent today
    if (contact.lastEmailDate) {
      const lastEmailDate = new Date(contact.lastEmailDate);
      if (lastEmailDate >= today && lastEmailDate < tomorrow) {
        emailsSentToday++;
        if (contact.company) {
          companiesContactedToday.add(contact.company);
        }
      }
    }

    // Count total emails sent (based on current step - 1, since step indicates next email to send after initial)
    // If contact is at step 2+, they've received at least 1 email
    // Also count completed contacts
    if (contact.currentStep > 1 || contact.status === "Completed") {
      totalEmailsSent += Math.max(1, contact.currentStep - 1);
      if (contact.status === "Completed") {
        // Completed contacts have received all their sequence emails
        totalEmailsSent++; // Add the final email
      }
    } else if (contact.lastEmailDate) {
      // Step 1 contacts who have a last email date have been emailed once
      totalEmailsSent++;
    }

    // Count replies
    if (contact.replyReceived === "Yes") {
      totalReplies++;
    }
  }

  const availableSequences = getAvailableSequences();
  const overallReplyRate = totalEmailsSent > 0 
    ? Math.round((totalReplies / totalEmailsSent) * 100) 
    : 0;

  return {
    emailsSentToday: emailsSentToday,
    companiesContactedToday: companiesContactedToday.size,
    totalReplies: totalReplies,
    totalEmailsSent: totalEmailsSent,
    activeSequences: availableSequences.length,
    overallReplyRate: overallReplyRate
  };
}

/* ======================== TODAY'S SENT EMAILS ======================== */

/**
 * Gets unique companies to whom emails were sent today, along with contacts emailed.
 * (Moved from 14_Settings.gs for consolidation)
 */
function getTodaysSentCompanies() {
  const allContacts = getAllContactsData();
  const companiesMap = new Map();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  for (const contact of allContacts) {
    if (contact.lastEmailDate) {
      const lastEmailDateObject = new Date(contact.lastEmailDate);

      if (lastEmailDateObject >= today && lastEmailDateObject < tomorrow && contact.company) {
        const companyName = contact.company.trim();
        const contactFullName = `${contact.firstName || ''} ${contact.lastName || ''}`.trim();

        if (!companiesMap.has(companyName)) {
          companiesMap.set(companyName, {
            companyName: companyName,
            mostRecentOverallEmailDate: lastEmailDateObject,
            sampleEmailForDomain: contact.email,
            contactsEmailedToday: []
          });
        }

        const companyEntry = companiesMap.get(companyName);

        if (lastEmailDateObject > companyEntry.mostRecentOverallEmailDate) {
          companyEntry.mostRecentOverallEmailDate = lastEmailDateObject;
        }

        companyEntry.contactsEmailedToday.push({
          fullName: contactFullName || contact.email,
          title: contact.title || "N/A",
          email: contact.email,
          sentDate: lastEmailDateObject,
          step: contact.currentStep,
          sequence: contact.sequence
        });
      }
    }
  }

  const uniqueCompanies = Array.from(companiesMap.values());
  uniqueCompanies.sort((a, b) => b.mostRecentOverallEmailDate - a.mostRecentOverallEmailDate);
  uniqueCompanies.forEach(company => {
    company.contactsEmailedToday.sort((a, b) => b.sentDate - a.sentDate);
  });

  return uniqueCompanies;
}

/**
 * Builds the card to display companies to whom emails were sent today.
 * (Enhanced version of the one from 14_Settings.gs)
 */
function buildTodaysSentEmailsCard(e) {
  const page = parseInt(e && e.parameters && e.parameters.page || '1');
  const pageSize = CONFIG.PAGE_SIZE;

  const card = CardService.newCardBuilder();
  card.setHeader(CardService.newCardHeader()
    .setTitle("📤 Today's Sent Emails")
    .setSubtitle("Unique companies contacted today")
    .setImageUrl("https://www.gstatic.com/images/icons/material/system/1x/send_black_48dp.png"));

  const sentCompaniesData = getTodaysSentCompanies();

  const totalCompanies = sentCompaniesData.length;
  const totalPages = Math.ceil(totalCompanies / pageSize);
  const startIndex = (page - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalCompanies);
  const companiesToShow = sentCompaniesData.slice(startIndex, endIndex);

  const companiesSection = CardService.newCardSection();

  if (totalCompanies === 0) {
    companiesSection.addWidget(CardService.newTextParagraph()
      .setText("No emails have been recorded as sent today.\n\nEmails are tracked when you use the bulk email feature to create drafts or send messages."));
  } else {
    companiesSection.setHeader(`Companies Emailed (${startIndex + 1}-${endIndex} of ${totalCompanies})`);
    
    for (const companyData of companiesToShow) {
      companiesSection.addWidget(CardService.newTextParagraph()
        .setText(`<b>${companyData.companyName}</b>`));

      const buttonSet = CardService.newButtonSet();

      const linkedInUrl = `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(companyData.companyName)}`;
      buttonSet.addButton(CardService.newTextButton()
        .setText("🔵 LinkedIn")
        .setOpenLink(CardService.newOpenLink().setUrl(linkedInUrl)));

      companiesSection.addWidget(buttonSet);

      if (companyData.contactsEmailedToday && companyData.contactsEmailedToday.length > 0) {
        for (const contactInfo of companyData.contactsEmailedToday) {
          const formattedSentDate = Utilities.formatDate(contactInfo.sentDate, Session.getScriptTimeZone(), "h:mm a");
          const stepInfo = contactInfo.step ? `Step ${contactInfo.step - 1}` : "";
          const contactText = `${contactInfo.fullName} | ${contactInfo.title} | ${stepInfo} | ${formattedSentDate}`;
          
          companiesSection.addWidget(CardService.newDecoratedText()
            .setText(contactInfo.email)
            .setBottomLabel(contactText)
            .setWrapText(true));
        }
      }

      companiesSection.addWidget(CardService.newDivider());
    }

    addPaginationButtons(companiesSection, page, totalPages, "buildTodaysSentEmailsCard", {});
  }

  card.addSection(companiesSection);

  // Fixed footer navigation (persistent at bottom)
  const fixedFooter = CardService.newFixedFooter()
      .setPrimaryButton(CardService.newTextButton()
          .setText("← Back to Analytics")
          .setOnClickAction(CardService.newAction()
              .setFunctionName("buildAnalyticsHubCard")));
  card.setFixedFooter(fixedFooter);

  return card.build();
}

/* ======================== REPLY TRACKING ======================== */

/**
 * Builds the Reply Tracking card showing contacts who have replied
 */
function buildReplyTrackingCard(e) {
  const page = parseInt(e && e.parameters && e.parameters.page || '1');
  const pageSize = CONFIG.PAGE_SIZE;

  const card = CardService.newCardBuilder();
  card.setHeader(CardService.newCardHeader()
      .setTitle("💬 Reply Tracking")
      .setSubtitle("Contacts who have responded")
      .setImageUrl("https://www.gstatic.com/images/icons/material/system/1x/forum_black_48dp.png"));

  const allContacts = getAllContactsData();
  
  // Filter to contacts with replies
  const contactsWithReplies = allContacts.filter(c => c.replyReceived === "Yes");
  contactsWithReplies.sort((a, b) => {
    // Sort by reply date descending (most recent first)
    const dateA = a.replyDate ? new Date(a.replyDate) : new Date(0);
    const dateB = b.replyDate ? new Date(b.replyDate) : new Date(0);
    return dateB - dateA;
  });

  const totalReplies = contactsWithReplies.length;
  const totalPages = Math.ceil(totalReplies / pageSize);
  const startIndex = (page - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalReplies);
  const repliesToShow = contactsWithReplies.slice(startIndex, endIndex);

  // Summary section
  const summarySection = CardService.newCardSection();
  summarySection.addWidget(CardService.newKeyValue()
      .setTopLabel("Total Replies Detected")
      .setContent(totalReplies.toString())
      .setBottomLabel("Click 'Check for Replies' on Analytics hub to scan for new replies"));
  card.addSection(summarySection);

  // Replies list section
  const repliesSection = CardService.newCardSection();

  if (totalReplies === 0) {
    repliesSection.addWidget(CardService.newTextParagraph()
        .setText("No replies detected yet.\n\nUse the 'Check for Replies Now' button on the Analytics hub to scan your inbox for responses from contacts."));
  } else {
    repliesSection.setHeader(`Replies (${startIndex + 1}-${endIndex} of ${totalReplies})`);

    for (const contact of repliesToShow) {
      const fullName = `${contact.firstName} ${contact.lastName}`.trim();
      const replyDateStr = contact.replyDate 
        ? Utilities.formatDate(new Date(contact.replyDate), Session.getScriptTimeZone(), "MMM dd, yyyy h:mm a")
        : "Date unknown";
      
      repliesSection.addWidget(CardService.newDecoratedText()
          .setTopLabel(contact.company || "No Company")
          .setText(`<b>${fullName}</b>`)
          .setBottomLabel(`${contact.sequence || "No Sequence"} • Replied: ${replyDateStr}`)
          .setWrapText(true)
          .setOnClickAction(CardService.newAction()
              .setFunctionName("viewContactCard")
              .setParameters({email: contact.email, page: '1'})));
    }

    addPaginationButtons(repliesSection, page, totalPages, "buildReplyTrackingCard", {});
  }

  card.addSection(repliesSection);

  // Fixed footer navigation (persistent at bottom)
  const fixedFooter = CardService.newFixedFooter()
      .setPrimaryButton(CardService.newTextButton()
          .setText("← Back to Analytics")
          .setOnClickAction(CardService.newAction()
              .setFunctionName("buildAnalyticsHubCard")));
  card.setFixedFooter(fixedFooter);

  return card.build();
}

/* ======================== SEQUENCE ANALYTICS ======================== */

/**
 * Builds the Sequence Analytics card with performance metrics per sequence
 */
function buildSequenceAnalyticsCard(e) {
  const card = CardService.newCardBuilder();
  card.setHeader(CardService.newCardHeader()
      .setTitle("📈 Sequence Performance")
      .setSubtitle("Metrics by email sequence")
      .setImageUrl("https://www.gstatic.com/images/icons/material/system/1x/trending_up_black_48dp.png"));

  const sequenceStats = getSequencePerformanceStats();
  const sequences = Object.keys(sequenceStats).sort();

  if (sequences.length === 0) {
    const emptySection = CardService.newCardSection();
    emptySection.addWidget(CardService.newTextParagraph()
        .setText("No sequence data available yet.\n\nStart sending emails to see performance metrics here."));
    card.addSection(emptySection);
  } else {
    // Create a section for each sequence (with collapsible for step details)
    for (const sequenceName of sequences) {
      const stats = sequenceStats[sequenceName];
      const replyRate = stats.totalSent > 0 
        ? Math.round((stats.totalReplies / stats.totalSent) * 100) 
        : 0;

      const sequenceSection = CardService.newCardSection()
          .setHeader(`📧 ${sequenceName}`)
          .setCollapsible(true)
          .setNumUncollapsibleWidgets(2);

      // Summary metrics
      sequenceSection.addWidget(CardService.newKeyValue()
          .setTopLabel("Total Emails Sent")
          .setContent(stats.totalSent.toString())
          .setBottomLabel(`${stats.activeContacts} active, ${stats.completedContacts} completed`));

      sequenceSection.addWidget(CardService.newKeyValue()
          .setTopLabel("Replies")
          .setContent(`${stats.totalReplies} (${replyRate}% rate)`)
          .setBottomLabel(replyRate >= 10 ? "✅ Good engagement" : replyRate >= 5 ? "🟡 Average" : "🔴 Needs attention"));

      // Per-step breakdown
      sequenceSection.addWidget(CardService.newTextParagraph()
          .setText("<b>Breakdown by Step:</b>"));

      const stepCount = getSequenceStepCount(sequenceName);
      for (let step = 1; step <= stepCount; step++) {
        const stepStats = stats.steps[step] || { sent: 0, replies: 0 };
        const stepReplyRate = stepStats.sent > 0 
          ? Math.round((stepStats.replies / stepStats.sent) * 100) 
          : 0;
        
        const stepLabel = step === 1 ? "Introduction" : `Follow-up ${step - 1}`;
        sequenceSection.addWidget(CardService.newDecoratedText()
            .setText(`Step ${step}: ${stepLabel}`)
            .setBottomLabel(`${stepStats.sent} sent • ${stepStats.replies} replies (${stepReplyRate}%)`));
      }

      card.addSection(sequenceSection);
    }
  }

  // Fixed footer navigation (persistent at bottom)
  const fixedFooter = CardService.newFixedFooter()
      .setPrimaryButton(CardService.newTextButton()
          .setText("← Back to Analytics")
          .setOnClickAction(CardService.newAction()
              .setFunctionName("buildAnalyticsHubCard")));
  card.setFixedFooter(fixedFooter);

  return card.build();
}

/**
 * Gets performance statistics grouped by sequence
 */
function getSequencePerformanceStats() {
  const allContacts = getAllContactsData();
  const stats = {};

  for (const contact of allContacts) {
    const sequenceName = contact.sequence || "Unassigned";
    
    if (!stats[sequenceName]) {
      stats[sequenceName] = {
        totalSent: 0,
        totalReplies: 0,
        activeContacts: 0,
        completedContacts: 0,
        steps: {}
      };
    }

    const seqStats = stats[sequenceName];

    // Count status
    if (contact.status === "Active" || contact.status === "Paused") {
      seqStats.activeContacts++;
    } else if (contact.status === "Completed") {
      seqStats.completedContacts++;
    }

    // Calculate emails sent for this contact
    // If they have a lastEmailDate, at least one email was sent
    if (contact.lastEmailDate) {
      // The step they're on is the NEXT email to send
      // So emails sent = currentStep - 1 (minimum 1 if they have lastEmailDate)
      const emailsSent = Math.max(1, contact.currentStep - 1);
      
      // If completed, they've received all emails up to their sequence's max step
      const finalEmailsSent = contact.status === "Completed" 
        ? getSequenceStepCount(sequenceName)
        : emailsSent;
      
      seqStats.totalSent += finalEmailsSent;

      // Track per-step metrics
      for (let step = 1; step <= finalEmailsSent; step++) {
        if (!seqStats.steps[step]) {
          seqStats.steps[step] = { sent: 0, replies: 0 };
        }
        seqStats.steps[step].sent++;
      }
    }

    // Count replies
    if (contact.replyReceived === "Yes") {
      seqStats.totalReplies++;
      
      // Attribute reply to the step they were on when reply was received
      // This is an approximation - ideally we'd track which step generated the reply
      const replyStep = Math.max(1, contact.currentStep - 1);
      if (!seqStats.steps[replyStep]) {
        seqStats.steps[replyStep] = { sent: 0, replies: 0 };
      }
      seqStats.steps[replyStep].replies++;
    }
  }

  return stats;
}

/* ======================== TEMPLATE ANALYTICS ======================== */

/**
 * Builds the Template Analytics card showing effectiveness by template
 */
function buildTemplateAnalyticsCard(e) {
  const card = CardService.newCardBuilder();
  card.setHeader(CardService.newCardHeader()
      .setTitle("📋 Template Effectiveness")
      .setSubtitle("Performance by email template")
      .setImageUrl("https://www.gstatic.com/images/icons/material/system/1x/article_black_48dp.png"));

  const templateStats = getTemplatePerformanceStats();

  if (templateStats.length === 0) {
    const emptySection = CardService.newCardSection();
    emptySection.addWidget(CardService.newTextParagraph()
        .setText("No template data available yet.\n\nStart sending emails to see which templates perform best."));
    card.addSection(emptySection);
  } else {
    // Sort templates by reply rate descending
    templateStats.sort((a, b) => b.replyRate - a.replyRate);

    const templatesSection = CardService.newCardSection()
        .setHeader("Templates Ranked by Reply Rate");

    for (const template of templateStats) {
      const performanceIcon = template.replyRate >= 10 ? "🏆" 
        : template.replyRate >= 5 ? "✅" 
        : template.replyRate >= 1 ? "🟡" 
        : "🔴";

      templatesSection.addWidget(CardService.newDecoratedText()
          .setTopLabel(`${template.sequence} • Step ${template.step}`)
          .setText(`${performanceIcon} ${template.name}`)
          .setBottomLabel(`${template.sent} sent • ${template.replies} replies • ${template.replyRate}% rate`)
          .setWrapText(true));
    }

    card.addSection(templatesSection);

    // Tips section
    const tipsSection = CardService.newCardSection()
        .setHeader("💡 Optimization Tips")
        .setCollapsible(true);

    tipsSection.addWidget(CardService.newTextParagraph()
        .setText("• <b>High performers (🏆 10%+)</b>: Consider using similar approaches in other templates\n\n" +
                 "• <b>Average (🟡 1-5%)</b>: Try A/B testing with different subject lines or opening hooks\n\n" +
                 "• <b>Low performers (🔴 <1%)</b>: Review template content, timing, or target audience"));

    card.addSection(tipsSection);
  }

  // Fixed footer navigation (persistent at bottom)
  const fixedFooter = CardService.newFixedFooter()
      .setPrimaryButton(CardService.newTextButton()
          .setText("← Back to Analytics")
          .setOnClickAction(CardService.newAction()
              .setFunctionName("buildAnalyticsHubCard")));
  card.setFixedFooter(fixedFooter);

  return card.build();
}

/**
 * Gets performance statistics for each template
 */
function getTemplatePerformanceStats() {
  const allContacts = getAllContactsData();
  const availableSequences = getAvailableSequences();
  const templateStats = [];

  // Build a map of template usage
  const templateUsage = new Map(); // Key: "sequence|step", Value: {sent, replies}

  for (const contact of allContacts) {
    if (!contact.sequence || !contact.lastEmailDate) continue;

    // Calculate how many emails were sent
    const emailsSent = contact.status === "Completed"
      ? getSequenceStepCount(contact.sequence)
      : Math.max(0, contact.currentStep - 1);

    for (let step = 1; step <= emailsSent; step++) {
      const key = `${contact.sequence}|${step}`;
      if (!templateUsage.has(key)) {
        templateUsage.set(key, { sent: 0, replies: 0 });
      }
      templateUsage.get(key).sent++;
    }

    // Attribute reply to the step before current
    if (contact.replyReceived === "Yes" && emailsSent > 0) {
      const replyStep = Math.max(1, contact.currentStep - 1);
      const key = `${contact.sequence}|${replyStep}`;
      if (templateUsage.has(key)) {
        templateUsage.get(key).replies++;
      }
    }
  }

  // Convert to array with template names
  for (const sequence of availableSequences) {
    const templates = getEmailTemplates(sequence);
    const stepCount = getSequenceStepCount(sequence);

    for (let step = 1; step <= stepCount; step++) {
      const key = `${sequence}|${step}`;
      const usage = templateUsage.get(key) || { sent: 0, replies: 0 };
      
      const template = templates.find(t => t.step === step);
      const templateName = template ? template.name : `Step ${step}`;

      if (usage.sent > 0) {
        templateStats.push({
          sequence: sequence,
          step: step,
          name: templateName,
          sent: usage.sent,
          replies: usage.replies,
          replyRate: Math.round((usage.replies / usage.sent) * 100)
        });
      }
    }
  }

  return templateStats;
}

/* ======================== REPLY DETECTION ======================== */

/**
 * Manual trigger for reply checking
 */
function runManualReplyCheck() {
  try {
    const result = checkForReplies();
    
    return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification()
            .setText(`✅ Scan complete! Found ${result.newReplies} new replies.`))
        .setNavigation(CardService.newNavigation()
            .updateCard(buildAnalyticsHubCard()))
        .build();
  } catch (error) {
    console.error("Error in manual reply check: " + error);
    return createNotification("Error checking replies: " + error.message);
  }
}

/**
 * Checks for replies from contacts in the database.
 * Enhanced with OOO filtering, company-wide sequence ending, and per-company notification emails.
 * When a real (non-OOO) reply is detected, all contacts in the same company are marked Completed.
 */
function checkForReplies() {
  const allContacts = getAllContactsData();
  const userProperties = PropertiesService.getUserProperties();
  const spreadsheetId = userProperties.getProperty("SPREADSHEET_ID");
  const replyCursorKey = "REPLY_CHECK_CURSOR";
  
  if (!spreadsheetId) {
    return { newReplies: 0, checked: 0, companyCompletions: [], companiesWithReplies: new Set(), error: "No database connected" };
  }

  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  const contactsSheet = spreadsheet.getSheetByName(CONFIG.CONTACTS_SHEET_NAME);
  
  if (!contactsSheet) {
    return { newReplies: 0, error: "Contacts sheet not found" };
  }

  const userEmail = Session.getActiveUser().getEmail().toLowerCase();
  let newRepliesFound = 0;
  const updates = [];
  const threadHeals = [];
  const processedCompanies = new Set();
  const companyCompletions = [];
  const companiesWithReplies = new Set();

  const contactsToCheck = allContacts.filter(c =>
    c.lastEmailDate &&
    c.replyReceived !== "Yes" &&
    (c.step1Subject || c.threadId || c.step1SentMessageId)
  );

  console.log(`Checking ${contactsToCheck.length} contacts for replies...`);

  if (contactsToCheck.length === 0) {
    userProperties.deleteProperty(replyCursorKey);
    return { newReplies: 0, checked: 0, companyCompletions: [], companiesWithReplies: new Set() };
  }

  const BATCH_SIZE = 100;
  const contactsCount = contactsToCheck.length;
  const batchCount = Math.min(BATCH_SIZE, contactsCount);
  let startIndex = parseInt(userProperties.getProperty(replyCursorKey) || "0", 10);
  if (isNaN(startIndex) || startIndex < 0) {
    startIndex = 0;
  }
  if (startIndex >= contactsCount) {
    startIndex = 0;
  }

  const contactsToProcess = [];
  for (let i = 0; i < batchCount; i++) {
    contactsToProcess.push(contactsToCheck[(startIndex + i) % contactsCount]);
  }

  const nextIndex = (startIndex + batchCount) % contactsCount;
  userProperties.setProperty(replyCursorKey, String(nextIndex));

  for (const contact of contactsToProcess) {
    try {
      // Layered thread lookup, ordered most-reliable → least. Subject-based
      // lookups break the moment the user edits a subject in Gmail (common
      // when dummy-proofing sequences); threadId and step1SentMessageId are
      // immune to subject changes. The date+recipient window at the end
      // catches legacy contacts who have neither stored.
      let thread = null;

      // 1. Stored threadId — fastest, subject-proof.
      if (contact.threadId) {
        try {
          thread = GmailApp.getThreadById(contact.threadId);
        } catch (e) {
          // Thread ID might be stale; fall through.
        }
      }

      // 2. Gmail internal message ID — subject-proof, works whenever Step 1
      //    send-time capture stored it. Lookup via getMessageById then thread.
      if (!thread && contact.step1SentMessageId) {
        try {
          const msg = GmailApp.getMessageById(contact.step1SentMessageId);
          if (msg) thread = msg.getThread();
        } catch (e) {
          // Stale message id; fall through.
        }
      }

      // 3. Subject search — fragile (fails on subject edits) but the legacy
      //    fallback for contacts with neither threadId nor step1SentMessageId.
      if (!thread && contact.step1Subject) {
        const searchSubject = contact.step1Subject.replace(/\|/g, ' ').replace(/"/g, '\\"');
        const searchQuery = `to:(${contact.email}) in:sent subject:("${searchSubject}")`;

        const threads = GmailApp.search(searchQuery, 0, 3);

        for (const t of threads) {
          const messages = t.getMessages();
          if (messages.length > 0) {
            const firstMsg = messages[0];
            if (firstMsg.getSubject() === contact.step1Subject ||
                firstMsg.getTo().toLowerCase().includes(contact.email.toLowerCase())) {
              thread = t;
              break;
            }
          }
        }
      }

      // 4. Date + recipient window — subject-proof last resort. Matches the
      //    pattern findThreadForLabeling_ already uses. Picks the thread whose
      //    sent message lands closest in time to the contact's lastEmailDate.
      if (!thread && contact.lastEmailDate) {
        const emailDate = new Date(contact.lastEmailDate);
        if (!isNaN(emailDate)) {
          const windowStart = new Date(emailDate);
          windowStart.setDate(windowStart.getDate() - 1);
          const windowEnd = new Date(emailDate);
          windowEnd.setDate(windowEnd.getDate() + 2);
          const startStr = Utilities.formatDate(windowStart, Session.getScriptTimeZone(), "yyyy/MM/dd");
          const endStr = Utilities.formatDate(windowEnd, Session.getScriptTimeZone(), "yyyy/MM/dd");
          const dateQuery = `from:me to:(${contact.email}) in:sent after:${startStr} before:${endStr}`;

          const dateThreads = GmailApp.search(dateQuery, 0, 10);
          const contactLower = contact.email.toLowerCase();
          const targetTime = emailDate.getTime();
          let bestMatch = null;
          let closestDiff = Infinity;

          for (const t of dateThreads) {
            for (const m of t.getMessages()) {
              if (m.isDraft()) continue;
              const toHeader = m.getTo().toLowerCase();
              if (!toHeader.includes(contactLower)) continue;
              const fromHeader = m.getFrom().toLowerCase();
              if (!fromHeader.includes(userEmail)) continue;
              const diff = Math.abs(m.getDate().getTime() - targetTime);
              if (diff < closestDiff) {
                closestDiff = diff;
                bestMatch = t;
              }
            }
          }
          if (bestMatch) {
            thread = bestMatch;
            console.log(`Reply check: date-window fallback matched thread for ${contact.email} (subject likely changed).`);
          }
        }
      }

      // 5. Inbound-from-contact search — fully subject-, thread-id- and
      //    message-id-independent. Layers 1-4 all hinge on first locating OUR
      //    sent message/thread; when the user edits the Step 1 subject in Gmail
      //    before sending (dummy-proofing), the captured threadId/messageId can
      //    be invalidated by Gmail, the stored subject goes stale, and — because
      //    lastEmailDate is the *draft* time — a late send falls outside the
      //    date window. A reply is, by definition, inbound mail FROM the contact
      //    that arrives after we emailed them, so search for exactly that. This
      //    is the catch-all that makes detection survive subject changes.
      if (!thread && contact.lastEmailDate) {
        const anchorDate = new Date(contact.lastEmailDate);
        if (!isNaN(anchorDate)) {
          const sinceDate = new Date(anchorDate);
          sinceDate.setDate(sinceDate.getDate() - 2); // buffer for draft-vs-send / timezone skew
          const sinceStr = Utilities.formatDate(sinceDate, Session.getScriptTimeZone(), "yyyy/MM/dd");
          const inboundQuery = `from:(${contact.email}) after:${sinceStr}`;
          const inboundThreads = GmailApp.search(inboundQuery, 0, 5);
          const contactLower = contact.email.toLowerCase();
          for (const t of inboundThreads) {
            const hasInboundFromContact = t.getMessages().some(m => {
              const f = extractEmailFromHeader_(m.getFrom());
              return f && f.toLowerCase() === contactLower;
            });
            if (hasInboundFromContact) {
              thread = t;
              console.log(`Reply check: inbound-search fallback matched thread for ${contact.email} (subject/thread id likely changed).`);
              break;
            }
          }
        }
      }

      if (thread) {
        // Self-heal: if the thread was recovered via a fallback (its id differs
        // from what's stored), persist the corrected, subject-proof threadId so
        // future runs hit the fast layer-1 path and Step 2+ follow-ups thread
        // onto the right conversation.
        try {
          const resolvedThreadId = thread.getId();
          if (resolvedThreadId && resolvedThreadId !== contact.threadId) {
            threadHeals.push({ rowIndex: contact.rowIndex, threadId: resolvedThreadId });
          }
        } catch (healErr) {
          // Best-effort; healing must never break reply detection.
        }

        const messages = thread.getMessages();
        
        for (const message of messages) {
          const fromEmail = extractEmailFromHeader_(message.getFrom());
          
          if (fromEmail && fromEmail.toLowerCase() === contact.email.toLowerCase()) {
            if (isOOOMessage_(message)) {
              console.log(`Skipping OOO auto-reply from ${contact.email}`);
              continue;
            }

            // Real reply detected
            updates.push({
              rowIndex: contact.rowIndex,
              replyReceived: "Yes",
              replyDate: message.getDate(),
              status: "Completed",
              clearNextStep: true
            });
            newRepliesFound++;

            const companyName = (contact.company || "").trim();
            if (companyName) {
              companiesWithReplies.add(companyName);
            }

            // Company-wide sequence ending (once per company per batch)
            if (companyName && !processedCompanies.has(companyName)) {
              processedCompanies.add(companyName);

              const companyContacts = allContacts.filter(c => 
                c.company === contact.company &&
                c.email.toLowerCase() !== contact.email.toLowerCase() &&
                c.status !== "Completed" && c.status !== "Unsubscribed"
              );

              const completedList = [];
              for (const cc of companyContacts) {
                updates.push({
                  rowIndex: cc.rowIndex,
                  status: "Completed",
                  clearNextStep: true
                });
                completedList.push({ 
                  name: `${cc.firstName} ${cc.lastName}`.trim() || cc.email, 
                  email: cc.email 
                });
              }

              companyCompletions.push({
                company: companyName,
                repliedContact: {
                  name: `${contact.firstName} ${contact.lastName}`.trim() || contact.email,
                  email: contact.email
                },
                completedContacts: completedList
              });
            }

            break;
          }
        }
      }
    } catch (error) {
      console.error(`Error checking replies for ${contact.email}: ${error}`);
    }
  }

  // Batch write all updates to the sheet
  if (updates.length > 0) {
    for (const update of updates) {
      if (update.replyReceived) {
        contactsSheet.getRange(update.rowIndex, CONTACT_COLS.REPLY_RECEIVED + 1).setValue(update.replyReceived);
        contactsSheet.getRange(update.rowIndex, CONTACT_COLS.REPLY_DATE + 1).setValue(update.replyDate);
      }
      if (update.status) {
        contactsSheet.getRange(update.rowIndex, CONTACT_COLS.STATUS + 1).setValue(update.status);
      }
      if (update.clearNextStep) {
        contactsSheet.getRange(update.rowIndex, CONTACT_COLS.NEXT_STEP_DATE + 1).setValue("");
        contactsSheet.getRange(update.rowIndex, CONTACT_COLS.PERSONAL_CALLED + 1).setValue("No");
        contactsSheet.getRange(update.rowIndex, CONTACT_COLS.WORK_CALLED + 1).setValue("No");
      }
    }
    SpreadsheetApp.flush();
    clearContactCache();

    const replyLog = `Found ${newRepliesFound} new replies from ${contactsToProcess.length} contacts checked.`;
    const companyLog = companyCompletions.length > 0
      ? ` Ended sequences for ${companyCompletions.length} companies.`
      : "";
    logAction("Reply Check", replyLog + companyLog);
  }

  // Persist thread IDs recovered via fallback (subject-proof identifiers), even
  // for contacts that haven't replied yet, so subsequent runs hit the fast,
  // subject-proof path instead of repeating the fallback search every hour.
  if (threadHeals.length > 0) {
    for (const heal of threadHeals) {
      contactsSheet.getRange(heal.rowIndex, CONTACT_COLS.THREAD_ID + 1).setValue(heal.threadId);
    }
    SpreadsheetApp.flush();
    clearContactCache();
    console.log(`Reply check: healed ${threadHeals.length} thread ID(s) recovered via fallback.`);
    logAction("Reply Check", `Healed ${threadHeals.length} thread ID(s) via fallback search.`);
  }

  // Send per-company notification emails
  if (companyCompletions.length > 0) {
    const senderEmail = Session.getActiveUser().getEmail();
    for (const completion of companyCompletions) {
      try {
        sendReplyNotificationEmail_(senderEmail, completion);
      } catch (emailError) {
        console.error(`Failed to send reply notification for ${completion.company}: ${emailError}`);
      }
    }
  }

  if (contactsToCheck.length > BATCH_SIZE) {
    console.log(
      `${contactsToCheck.length - batchCount} contacts not checked this run (batch limit ${BATCH_SIZE}). ` +
      `Next run starts at index ${nextIndex}.`
    );
  }

  return { 
    newReplies: newRepliesFound, 
    checked: batchCount,
    companyCompletions: companyCompletions,
    companiesWithReplies: companiesWithReplies
  };
}

/**
 * Detects OOO / auto-reply messages using Advanced Gmail API headers and subject patterns.
 * @param {GmailMessage} message - The Gmail message to check
 * @returns {boolean} True if the message is an OOO or auto-reply
 */
function isOOOMessage_(message) {
  try {
    const msgData = Gmail.Users.Messages.get('me', message.getId(), {
      format: 'metadata',
      metadataHeaders: ['Auto-Submitted', 'X-Auto-Response-Suppress']
    });

    const headers = (msgData.payload && msgData.payload.headers) || [];
    for (const header of headers) {
      if (header.name === 'Auto-Submitted' && header.value && header.value !== 'no') {
        return true;
      }
      if (header.name === 'X-Auto-Response-Suppress') {
        return true;
      }
    }
  } catch (e) {
    console.warn("Could not check OOO headers via Advanced Gmail API: " + e);
  }

  const subject = (message.getSubject() || '').toLowerCase();
  const oooPatterns = [
    'out of office', 'automatic reply', 'auto-reply', 'autoreply',
    'on vacation', 'away from office', 'i am currently out',
    'i\'m out of office', 'i will be out', 'i am out of'
  ];

  return oooPatterns.some(pattern => subject.includes(pattern));
}

/**
 * Sends a structured reply notification email with embedded JSON for contextual reactivation.
 * @param {string} recipientEmail - The user's email address
 * @param {Object} completion - { company, repliedContact: {name, email}, completedContacts: [{name, email}] }
 */
function sendReplyNotificationEmail_(recipientEmail, completion) {
  const { company, repliedContact, completedContacts } = completion;

  let bodyHtml = `<h2>Reply Detected &mdash; ${company}</h2>`;
  bodyHtml += `<p><b>${repliedContact.name}</b> (<a href="mailto:${repliedContact.email}">${repliedContact.email}</a>) `;
  bodyHtml += `from <b>${company}</b> has replied to your outreach sequence.</p>`;
  bodyHtml += `<p>${repliedContact.name}'s sequence has been marked as <b>Completed</b>.</p>`;

  if (completedContacts.length > 0) {
    bodyHtml += `<p>The following additional contacts from <b>${company}</b> were also marked Completed:</p><ul>`;
    for (const c of completedContacts) {
      bodyHtml += `<li>${c.name} (${c.email})</li>`;
    }
    bodyHtml += `</ul>`;
  }

  bodyHtml += `<hr><p><b>Need to reactivate?</b> Open this email in Gmail with the SoS add-on sidebar to see reactivation options.</p>`;

  const notificationData = {
    company: company,
    repliedContact: repliedContact,
    completedContacts: completedContacts
  };
  bodyHtml += `<!-- SOS_REPLY_NOTIFICATION:${JSON.stringify(notificationData)} -->`;

  const plainText = `${repliedContact.name} (${repliedContact.email}) from ${company} replied to your outreach. ` +
    (completedContacts.length > 0 
      ? `${completedContacts.length} other contact(s) from ${company} were also marked Completed.` 
      : "") +
    ` Open this email in Gmail with the SoS add-on for reactivation options.`;

  GmailApp.sendEmail(recipientEmail, `SoS: Reply Detected - ${company}`, plainText, {
    htmlBody: bodyHtml
  });
}

/* ======================== DAILY MAINTENANCE (MASTER TRIGGER) ======================== */

/**
 * Master daily maintenance function - runs at 4:30 AM
 * Combines all background tasks into one trigger to save quota
 * 
 * Tasks:
 * 1. Thread Pre-Validation - finds message IDs for contacts ready for Step 2+
 * 2. Reply Detection - scans for replies from contacts
 * 3. Auto-Labeling - labels unlabeled contacts via processLabelingBatch
 */
function dailyMaintenance() {
  console.log("=== DAILY MAINTENANCE STARTED ===");
  const maintenanceStartMs = Date.now();
  const MAX_DAILY_RUNTIME_MS = 5 * 60 * 1000;
  const RUNTIME_SAFETY_BUFFER_MS = 45 * 1000;
  
  // Clear contact cache at start of daily maintenance to ensure fresh data
  clearContactCache();
  
  let threadValidationResult = { validated: 0, total: 0 };
  let replyCheckResult = { newReplies: 0, checked: 0 };
  let labelingResult = { labeled: 0, total: 0, scanned: 0, skipped: 0, passes: 0, remaining: 0, reason: "not_run" };

  // TASK 1: Thread Pre-Validation
  console.log("\n--- TASK 1: Thread Pre-Validation ---");
  try {
    threadValidationResult = runThreadPreValidation();
  } catch (error) {
    console.error("Thread pre-validation failed: " + error);
    logAction("Error", "Thread pre-validation failed: " + error.toString());
  }

  // TASK 2: Reply Detection (sends per-company notification emails internally)
  console.log("\n--- TASK 2: Reply Detection ---");
  try {
    replyCheckResult = checkForReplies();
  } catch (error) {
    console.error("Reply detection failed: " + error);
    logAction("Error", "Reply detection failed: " + error.toString());
  }

  // TASK 3: Auto-label any unlabeled contacts
  console.log("\n--- TASK 3: Auto-Labeling ---");
  try {
    const elapsedMs = Date.now() - maintenanceStartMs;
    const remainingRuntimeMs = Math.max(0, MAX_DAILY_RUNTIME_MS - elapsedMs - RUNTIME_SAFETY_BUFFER_MS);

    if (remainingRuntimeMs <= 0) {
      console.log("Auto-labeling skipped: no runtime budget left after Tasks 1 and 2.");
      labelingResult.reason = "no_runtime_budget";
    } else {
      labelingResult = runAutoLabelingWithinBudget_(remainingRuntimeMs);
      console.log(
        `Auto-labeling: labeled ${labelingResult.labeled}/${labelingResult.total}, ` +
        `passes ${labelingResult.passes}, scanned ${labelingResult.scanned}, ` +
        `skipped ${labelingResult.skipped}, remaining ${labelingResult.remaining}, reason ${labelingResult.reason}.`
      );
    }
  } catch (error) {
    console.error("Auto-labeling failed: " + error);
    logAction("Error", "Auto-labeling failed: " + error.toString());
  }

  // Summary log
  const summary = `Thread validation: ${threadValidationResult.validated}/${threadValidationResult.total}. ` +
                  `Replies found: ${replyCheckResult.newReplies} (checked ${replyCheckResult.checked}). ` +
                  `Labeled: ${labelingResult.labeled}/${labelingResult.total} ` +
                  `(passes ${labelingResult.passes}, scanned ${labelingResult.scanned}, ` +
                  `skipped ${labelingResult.skipped}, remaining ${labelingResult.remaining}).`;
  console.log("\n=== DAILY MAINTENANCE COMPLETE ===");
  console.log(summary);
  logAction("Daily Maintenance", summary);
}

/**
 * Runs multiple auto-labeling passes within a bounded time budget.
 * Keeps single-trigger architecture while preventing Apps Script timeout.
 *
 * @param {number} availableBudgetMs - Milliseconds available for Task 3
 * @returns {{labeled:number,total:number,scanned:number,skipped:number,passes:number,remaining:number,reason:string}}
 */
function runAutoLabelingWithinBudget_(availableBudgetMs) {
  const DEFAULT_TASK_BUDGET_MS = 150 * 1000;
  const MAX_TASK_BUDGET_MS = 4 * 60 * 1000;
  const PER_PASS_BATCH_SIZE = 100;
  const PER_PASS_TIME_LIMIT_MS = 20 * 1000;
  const MAX_PASSES = 6;

  const effectiveBudgetMs = Math.max(0, Math.min(availableBudgetMs || DEFAULT_TASK_BUDGET_MS, MAX_TASK_BUDGET_MS));
  if (effectiveBudgetMs <= 0) {
    return { labeled: 0, total: 0, scanned: 0, skipped: 0, passes: 0, remaining: 0, reason: "no_budget" };
  }

  const startMs = Date.now();
  const aggregate = {
    labeled: 0,
    total: 0,
    scanned: 0,
    skipped: 0,
    passes: 0,
    remaining: 0,
    reason: "time_budget"
  };

  while (aggregate.passes < MAX_PASSES && (Date.now() - startMs) < effectiveBudgetMs) {
    const passResult = processLabelingBatch(PER_PASS_BATCH_SIZE, PER_PASS_TIME_LIMIT_MS);
    aggregate.passes++;

    if (aggregate.passes === 1) {
      aggregate.total = passResult.total || 0;
    }

    aggregate.labeled += passResult.labeled || 0;
    aggregate.scanned += passResult.scanned || 0;
    aggregate.skipped += passResult.skipped || 0;
    aggregate.remaining = Math.max(0, (passResult.total || 0) - (passResult.labeled || 0));

    if ((passResult.total || 0) === 0) {
      aggregate.reason = "complete";
      break;
    }

    // No matches found this pass; avoid burning full runtime on repeated no-op scans.
    if ((passResult.labeled || 0) === 0) {
      aggregate.reason = "no_matches";
      break;
    }
  }

  if (aggregate.reason !== "complete" && aggregate.reason !== "no_matches") {
    if (aggregate.passes >= MAX_PASSES) {
      aggregate.reason = "max_passes";
    }
  }

  return aggregate;
}

/**
 * Subject-independent recovery of a contact's sent Step 1 message. Searches the
 * user's Sent mail to the contact within a window around lastEmailDate (the
 * draft time) and returns the message closest in time. The forward window is
 * generous because a drafted email may be sent days later. Used by the hourly
 * maintenance pass to repair contacts whose stored Step 1 message id went stale
 * — e.g. Gmail invalidated the draft's id when the user edited the subject and
 * sent it afterwards.
 * @param {Object} contact Contact object (needs email + lastEmailDate)
 * @param {string} userEmail Lowercased sender address
 * @returns {GmailMessage|null}
 */
function relocateSentStep1ByWindow_(contact, userEmail) {
  if (!contact || !contact.lastEmailDate) return null;
  const anchor = new Date(contact.lastEmailDate);
  if (isNaN(anchor)) return null;

  const windowStart = new Date(anchor);
  windowStart.setDate(windowStart.getDate() - 2);
  const windowEnd = new Date(anchor);
  windowEnd.setDate(windowEnd.getDate() + 30); // draft may be sent days after creation
  const startStr = Utilities.formatDate(windowStart, Session.getScriptTimeZone(), "yyyy/MM/dd");
  const endStr = Utilities.formatDate(windowEnd, Session.getScriptTimeZone(), "yyyy/MM/dd");

  const query = `from:me to:(${contact.email}) is:sent after:${startStr} before:${endStr}`;
  const threads = GmailApp.search(query, 0, 10);
  const contactLower = contact.email.toLowerCase();
  const targetTime = anchor.getTime();
  let best = null;
  let closestDiff = Infinity;
  for (const t of threads) {
    for (const m of t.getMessages()) {
      if (m.isDraft()) continue;
      if (!m.getTo().toLowerCase().includes(contactLower)) continue;
      if (!m.getFrom().toLowerCase().includes(userEmail)) continue;
      const diff = Math.abs(m.getDate().getTime() - targetTime);
      if (diff < closestDiff) {
        closestDiff = diff;
        best = m;
      }
    }
  }
  return best;
}

/**
 * Runs thread pre-validation and returns results
 * Extracted from dailyThreadPreValidation for use in dailyMaintenance
 */
function runThreadPreValidation() {
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) {
    console.log("Thread Pre-Validation: No database connected.");
    return { validated: 0, total: 0 };
  }

  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  const contactsSheet = spreadsheet.getSheetByName(CONFIG.CONTACTS_SHEET_NAME);
  if (!contactsSheet) {
    console.log("Thread Pre-Validation: Contacts sheet not found.");
    return { validated: 0, total: 0 };
  }

  const allContacts = getAllContactsData();
  const userEmail = Session.getActiveUser().getEmail().toLowerCase();

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // PRE-PASS: reconcile threading state for ready-to-send contacts that already
  // have a step1SentMessageId. The main validation filter below skips these
  // (historical assumption: "we have what we need"), but editing a Step 1 subject
  // in Gmail before sending (dummy-proofing) breaks one of two ways:
  //   (a) the stored message ID is still valid but step1Subject is now stale, or
  //   (b) Gmail invalidated the draft's message ID on edit+send, so the stored ID
  //       resolves to nothing.
  // (a) is cheap to fix (read the live subject). (b) needs a subject-independent
  // re-location (recipient + time window), then writing back the corrected message
  // ID, thread ID, and subject — otherwise the next follow-up errors with
  // "Step 1 msg not found for reply". This runs in hourly maintenance, NOT at send
  // time, so it never risks the CardService 30s UI timeout.
  const contactsNeedingDriftCheck = allContacts.filter(c => {
    if (c.currentStep <= 1 || c.status !== 'Active') return false;
    if (!c.step1SentMessageId) return false; // legacy path handled below
    if (!c.nextStepDate) return false;
    const nextDate = new Date(c.nextStepDate);
    nextDate.setHours(0, 0, 0, 0);
    return nextDate.getTime() <= today.getTime();
  });

  let driftFixed = 0;
  let staleIdFixed = 0;
  if (contactsNeedingDriftCheck.length > 0) {
    console.log(`Subject-drift check: ${contactsNeedingDriftCheck.length} ready-to-send contacts.`);
    for (const contact of contactsNeedingDriftCheck) {
      // Resolve the stored message id and confirm it still points at this
      // contact's sent email.
      let msg = null;
      try {
        msg = GmailApp.getMessageById(contact.step1SentMessageId);
      } catch (e) {
        msg = null; // stale id — recover below
      }

      let storedIdUsable = false;
      if (msg) {
        try {
          storedIdUsable = !msg.isDraft() && msg.getTo().toLowerCase().includes(contact.email.toLowerCase());
        } catch (e) {
          storedIdUsable = false;
        }
      }

      if (storedIdUsable) {
        // (a) Stored id valid — reconcile the subject if it drifted.
        try {
          const actualSubject = msg.getSubject() || "";
          if (actualSubject && actualSubject !== contact.step1Subject) {
            console.log(`Subject drift for ${contact.email}: "${contact.step1Subject}" → "${actualSubject}"`);
            contactsSheet.getRange(contact.rowIndex, CONTACT_COLS.STEP1_SUBJECT + 1).setValue(actualSubject);
            driftFixed++;
          }
        } catch (e) {
          console.warn(`Subject-drift read failed for ${contact.email}: ${e && e.message ? e.message : e}`);
        }
        continue;
      }

      // (b) Stored id stale/unusable — re-locate the real sent Step 1 by recipient
      // + time window (subject-independent) and reconcile every threading field so
      // the next follow-up threads cleanly instead of erroring.
      const recovered = relocateSentStep1ByWindow_(contact, userEmail);
      if (recovered) {
        try {
          const recoveredSubject = recovered.getSubject() || "";
          contactsSheet.getRange(contact.rowIndex, CONTACT_COLS.STEP1_SENT_MESSAGE_ID + 1).setValue(recovered.getId());
          contactsSheet.getRange(contact.rowIndex, CONTACT_COLS.THREAD_ID + 1).setValue(recovered.getThread().getId());
          if (recoveredSubject) {
            contactsSheet.getRange(contact.rowIndex, CONTACT_COLS.STEP1_SUBJECT + 1).setValue(recoveredSubject);
          }
          console.log(`Stale-id recovery for ${contact.email}: re-located Step 1 (subject "${recoveredSubject}").`);
          staleIdFixed++;
        } catch (e) {
          console.warn(`Stale-id recovery write failed for ${contact.email}: ${e && e.message ? e.message : e}`);
        }
      } else {
        console.warn(`Stale-id recovery failed for ${contact.email} — no sent message found in window.`);
      }
    }
    if (driftFixed > 0) {
      console.log(`Subject-drift: patched ${driftFixed} contact(s) with corrected subject.`);
      logAction("Subject Drift", `Corrected ${driftFixed} stale step1Subject value(s).`);
    }
    if (staleIdFixed > 0) {
      console.log(`Stale-id recovery: reconciled ${staleIdFixed} contact(s) (message id + thread id + subject).`);
      logAction("Thread Repair", `Recovered ${staleIdFixed} Step 1 message(s) after subject change / stale id.`);
    }
  }

  const contactsNeedingValidation = allContacts.filter(c => {
    if (c.currentStep <= 1 || c.status !== 'Active') return false;
    if (c.step1SentMessageId) return false;
    if (!c.lastEmailDate) return false;

    if (!c.nextStepDate) return false;
    const nextDate = new Date(c.nextStepDate);
    nextDate.setHours(0, 0, 0, 0);

    return nextDate.getTime() <= today.getTime();
  });

  console.log(`Thread Pre-Validation: ${contactsNeedingValidation.length} contacts need legacy backfill.`);

  if (contactsNeedingValidation.length === 0) {
    return { validated: 0, total: 0, driftFixed: driftFixed };
  }

  let validatedCount = 0;
  let fallbackCount = 0;
  let subjectChangedCount = 0;
  const updates = [];

  for (const contact of contactsNeedingValidation) {
    try {
      console.log(`\n--- Processing: ${contact.email} ---`);
      console.log(`step1Subject: "${contact.step1Subject || '(empty)'}"`);
      console.log(`lastEmailDate: ${contact.lastEmailDate || '(empty)'}`);
      
      let foundMessage = null;
      let usedFallback = false;

      // STRATEGY 1: Try subject line + email search first
      if (contact.step1Subject) {
        const searchSubject = contact.step1Subject.replace(/"/g, '\\"').replace(/\|/g, ' ');
        const subjectQuery = `from:me to:(${contact.email}) is:sent subject:("${searchSubject}")`;
        console.log(`Strategy 1 for ${contact.email} - Searching with subject: "${contact.step1Subject}"`);
        
        const subjectThreads = GmailApp.search(subjectQuery, 0, 5);
        console.log(`Strategy 1 found ${subjectThreads.length} threads`);

        for (const thread of subjectThreads) {
          for (const msg of thread.getMessages()) {
            if (msg.isDraft()) continue;
            
            const toEmail = msg.getTo().toLowerCase();
            const msgSubject = msg.getSubject();
            
            if (toEmail.includes(contact.email.toLowerCase()) && msgSubject === contact.step1Subject) {
              foundMessage = msg;
              console.log(`Strategy 1 SUCCESS for ${contact.email}`);
              break;
            }
          }
          if (foundMessage) break;
        }
        
        if (!foundMessage) {
          console.log(`Strategy 1 FAILED for ${contact.email} - no exact subject match found`);
        }
      } else {
        console.log(`Strategy 1 SKIPPED for ${contact.email} - no step1Subject stored`);
      }

      // STRATEGY 2: Fallback to date + email
      if (!foundMessage && contact.lastEmailDate) {
        usedFallback = true;
        console.log(`Fallback triggered for ${contact.email} - subject search failed`);
        
        const emailDate = new Date(contact.lastEmailDate);
        console.log(`lastEmailDate for ${contact.email}: ${emailDate.toString()}`);
        
        const windowStart = new Date(emailDate);
        windowStart.setDate(windowStart.getDate() - 1);
        const windowEnd = new Date(emailDate);
        windowEnd.setDate(windowEnd.getDate() + 2);

        const startStr = Utilities.formatDate(windowStart, Session.getScriptTimeZone(), "yyyy/MM/dd");
        const endStr = Utilities.formatDate(windowEnd, Session.getScriptTimeZone(), "yyyy/MM/dd");

        const fallbackQuery = `from:me to:(${contact.email}) is:sent after:${startStr} before:${endStr}`;
        console.log(`Fallback search query: ${fallbackQuery}`);
        
        const fallbackThreads = GmailApp.search(fallbackQuery, 0, 10);
        console.log(`Fallback search found ${fallbackThreads.length} threads`);

        let bestMatch = null;
        let closestTimeDiff = Infinity;

        for (const thread of fallbackThreads) {
          for (const msg of thread.getMessages()) {
            if (msg.isDraft()) continue;
            
            const fromEmail = msg.getFrom().toLowerCase();
            const toEmail = msg.getTo().toLowerCase();
            
            if (fromEmail.includes(userEmail) && toEmail.includes(contact.email.toLowerCase())) {
              const msgDate = msg.getDate();
              const timeDiff = Math.abs(msgDate - emailDate);
              
              console.log(`Found candidate message - Subject: "${msg.getSubject()}", Date: ${msgDate.toString()}, TimeDiff: ${Math.round(timeDiff/1000/60)} minutes`);
              
              if (timeDiff < closestTimeDiff) {
                closestTimeDiff = timeDiff;
                bestMatch = msg;
              }
            }
          }
        }

        if (bestMatch) {
          foundMessage = bestMatch;
          fallbackCount++;
          console.log(`Fallback SUCCESS for ${contact.email} - found message with subject: "${bestMatch.getSubject()}"`);
        } else {
          console.log(`Fallback FAILED for ${contact.email} - no matching messages in threads`);
        }
      }

      // Store results
      if (foundMessage) {
        const actualSubject = foundMessage.getSubject();
        const subjectChanged = contact.step1Subject !== actualSubject;
        
        updates.push({
          rowIndex: contact.rowIndex,
          messageId: foundMessage.getId(),
          threadId: foundMessage.getThread().getId(),
          actualSubject: actualSubject,
          subjectChanged: subjectChanged
        });
        
        validatedCount++;
        
        if (subjectChanged) {
          subjectChangedCount++;
          console.log(`Subject changed: "${contact.step1Subject}" → "${actualSubject}"`);
        }
      } else {
        console.warn(`Could not find Step 1 message for ${contact.email}`);
      }

    } catch (e) {
      console.error(`Error processing ${contact.email}: ${e}`);
    }
  }

  // Batch write updates
  if (updates.length > 0) {
    for (const update of updates) {
      contactsSheet.getRange(update.rowIndex, CONTACT_COLS.STEP1_SENT_MESSAGE_ID + 1).setValue(update.messageId);
      contactsSheet.getRange(update.rowIndex, CONTACT_COLS.THREAD_ID + 1).setValue(update.threadId);
      
      if (update.subjectChanged) {
        contactsSheet.getRange(update.rowIndex, CONTACT_COLS.STEP1_SUBJECT + 1).setValue(update.actualSubject);
      }
    }
    SpreadsheetApp.flush();
  }

  const summary = `Validated ${validatedCount}/${contactsNeedingValidation.length}. Fallback: ${fallbackCount}. Subject fixes: ${subjectChangedCount + driftFixed} (${subjectChangedCount} legacy + ${driftFixed} drift).`;
  console.log(summary);

  return { validated: validatedCount, total: contactsNeedingValidation.length, driftFixed: driftFixed };
}

/* ======================== REPLY REACTIVATION ======================== */

/**
 * Builds a reactivation card when the user opens an SoS reply notification email.
 * Parses embedded JSON to identify completed contacts and offers reactivation options.
 * @param {GmailMessage} message - The SoS reply notification email
 */
function buildReplyReactivationCard(message) {
  const card = CardService.newCardBuilder();
  
  let notificationData = null;
  try {
    const body = message.getBody();
    const match = body.match(/<!-- SOS_REPLY_NOTIFICATION:(.*?) -->/);
    if (match && match[1]) {
      notificationData = JSON.parse(match[1]);
    }
  } catch (e) {
    console.error("Failed to parse reply notification data: " + e);
  }

  if (!notificationData) {
    card.setHeader(CardService.newCardHeader()
        .setTitle("Reply Notification")
        .setSubtitle("Could not parse notification data"));
    const errorSection = CardService.newCardSection();
    errorSection.addWidget(CardService.newTextParagraph()
        .setText("Unable to read the reactivation data from this email. The contacts may have been modified already."));
    card.addSection(errorSection);
    return card.build();
  }

  const { company, repliedContact, completedContacts } = notificationData;
  const allAffected = [repliedContact, ...completedContacts];

  card.setHeader(CardService.newCardHeader()
      .setTitle("Reply Detected")
      .setSubtitle(company)
      .setImageUrl("https://www.gstatic.com/images/icons/material/system/1x/reply_black_48dp.png"));

  // Reply info section
  const infoSection = CardService.newCardSection()
      .setHeader("Who Replied");
  infoSection.addWidget(CardService.newDecoratedText()
      .setTopLabel("Contact")
      .setText(`<b>${repliedContact.name}</b>`)
      .setBottomLabel(repliedContact.email)
      .setWrapText(true));
  card.addSection(infoSection);

  // Verify contacts against current database state
  const allContactsData = getAllContactsData();
  const contactMap = new Map(allContactsData.map(c => [c.email.toLowerCase(), c]));

  const completedSection = CardService.newCardSection()
      .setHeader("Contacts Marked Completed");

  let hasReactivatablContacts = false;

  if (allAffected.length === 0) {
    completedSection.addWidget(CardService.newTextParagraph()
        .setText("No additional contacts were affected."));
  } else {
    completedSection.addWidget(CardService.newTextParagraph()
        .setText("Select contacts to reactivate their sequences:"));

    const selectionInput = CardService.newSelectionInput()
        .setType(CardService.SelectionInputType.CHECK_BOX)
        .setFieldName("reactivateContacts");

    for (const affected of allAffected) {
      const dbContact = contactMap.get(affected.email.toLowerCase());
      const isReplier = affected.email.toLowerCase() === repliedContact.email.toLowerCase();
      const label = isReplier 
        ? `${affected.name} (${affected.email}) [REPLIED]`
        : `${affected.name} (${affected.email})`;
      
      const isCompleted = dbContact && dbContact.status === "Completed";
      if (isCompleted) {
        selectionInput.addItem(label, affected.email, false);
        hasReactivatablContacts = true;
      }
    }

    if (hasReactivatablContacts) {
      completedSection.addWidget(selectionInput);
    } else {
      completedSection.addWidget(CardService.newTextParagraph()
          .setText("All contacts have already been reactivated or are no longer Completed."));
    }
  }

  card.addSection(completedSection);

  // Action buttons
  if (hasReactivatablContacts) {
    const actionsSection = CardService.newCardSection();
    
    const allEmails = allAffected.map(c => c.email).join(",");

    actionsSection.addWidget(CardService.newButtonSet()
        .addButton(CardService.newTextButton()
            .setText("✓ Reactivate Selected")
            .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
            .setOnClickAction(CardService.newAction()
                .setFunctionName("reactivateSelectedContacts")
                .setParameters({ company: company })))
        .addButton(CardService.newTextButton()
            .setText("↻ Reactivate All")
            .setOnClickAction(CardService.newAction()
                .setFunctionName("reactivateAllContacts")
                .setParameters({ emails: allEmails, company: company }))));

    card.addSection(actionsSection);
  }

  const fixedFooter = CardService.newFixedFooter()
      .setPrimaryButton(CardService.newTextButton()
          .setText("← Main Menu")
          .setOnClickAction(CardService.newAction()
              .setFunctionName("buildAddOn")));
  card.setFixedFooter(fixedFooter);

  return card.build();
}

/**
 * Reactivates selected contacts from the reactivation card checkboxes.
 */
function reactivateSelectedContacts(e) {
  const formInput = e.formInput || {};
  const company = e.parameters.company || "";
  
  let selectedEmails = formInput.reactivateContacts;
  if (!selectedEmails) {
    return createNotification("No contacts selected for reactivation.");
  }
  if (!Array.isArray(selectedEmails)) {
    selectedEmails = [selectedEmails];
  }

  return reactivateContactsByEmail_(selectedEmails, company);
}

/**
 * Reactivates all contacts from the reactivation card.
 */
function reactivateAllContacts(e) {
  const emailsStr = e.parameters.emails || "";
  const company = e.parameters.company || "";
  
  if (!emailsStr) {
    return createNotification("No contacts to reactivate.");
  }
  const emails = emailsStr.split(",");
  return reactivateContactsByEmail_(emails, company);
}

/**
 * Reactivates contacts by setting them back to Active with next step date = today.
 * @param {string[]} emails - Array of email addresses to reactivate
 * @param {string} company - Company name for logging
 */
function reactivateContactsByEmail_(emails, company) {
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) {
    return createNotification("No database connected.");
  }

  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const contactsSheet = spreadsheet.getSheetByName(CONFIG.CONTACTS_SHEET_NAME);
    if (!contactsSheet) {
      return createNotification("Contacts sheet not found.");
    }

    const allContacts = getAllContactsData(spreadsheet);
    const contactMap = new Map(allContacts.map(c => [c.email.toLowerCase(), c]));
    const today = new Date();
    let reactivatedCount = 0;

    for (const email of emails) {
      const contact = contactMap.get(email.toLowerCase().trim());
      if (!contact || contact.status !== "Completed") continue;

      contactsSheet.getRange(contact.rowIndex, CONTACT_COLS.STATUS + 1).setValue("Active");
      contactsSheet.getRange(contact.rowIndex, CONTACT_COLS.NEXT_STEP_DATE + 1).setValue(today);
      contactsSheet.getRange(contact.rowIndex, CONTACT_COLS.PERSONAL_CALLED + 1).setValue("No");
      contactsSheet.getRange(contact.rowIndex, CONTACT_COLS.WORK_CALLED + 1).setValue("No");
      reactivatedCount++;
    }

    if (reactivatedCount > 0) {
      SpreadsheetApp.flush();
      clearContactCache();
      logAction("Reactivate Contacts", `Reactivated ${reactivatedCount} contact(s) from company "${company}".`);
    }

    return CardService.newActionResponseBuilder()
        .setNotification(CardService.newNotification()
            .setText(`✓ Reactivated ${reactivatedCount} contact(s) from ${company}.`))
        .setNavigation(CardService.newNavigation()
            .updateCard(buildAddOn()))
        .build();

  } catch (error) {
    console.error("Error reactivating contacts: " + error);
    logAction("Error", "Reactivation failed: " + error.toString());
    return createNotification("Error reactivating contacts: " + error.message);
  }
}


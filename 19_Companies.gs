/**
 * FILE: Companies Workspace
 *
 * PURPOSE:
 * Optional Companies view with minimal navigation and direct database reads.
 * No cache/index layers, no cross-module write hooks.
 *
 * KEY FUNCTIONS:
 * - buildCompaniesHubCard() - Single-card Companies workspace
 * - refreshCompaniesHubCard() - In-place refresh handler
 *
 * @version 1.1
 */

/* ======================== CONSTANTS ======================== */

const COMPANIES_MODULE_ENABLED_PROPERTY = "COMPANIES_MODULE_ENABLED";
const COMPANIES_CONTACT_PAGE_SIZE = 8;
const COMPANIES_SEGMENT_PREVIEW_LIMIT = 6;

/* ======================== ENTRYPOINTS ======================== */

/**
 * Builds the Companies hub card.
 * Uses direct reads from Contacts sheet on each load.
 */
function buildCompaniesHubCard(e) {
  const state = parseCompaniesState_(e);
  const card = CardService.newCardBuilder();

  card.setHeader(CardService.newCardHeader()
    .setTitle("🏢 Companies")
    .setSubtitle("Account context for outreach")
    .setImageUrl("https://www.gstatic.com/images/icons/material/system/1x/business_black_48dp.png"));

  if (!isCompaniesModuleEnabled_()) {
    const disabledSection = CardService.newCardSection().setHeader("Module Disabled");
    disabledSection.addWidget(CardService.newTextParagraph()
      .setText("Enable <b>Companies</b> in Settings to use this view."));
    disabledSection.addWidget(CardService.newButtonSet()
      .addButton(CardService.newTextButton()
        .setText("⚙️ Open Settings")
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(CardService.newAction().setFunctionName("buildSettingsCard"))));
    card.addSection(disabledSection);
    card.setFixedFooter(buildCompaniesFooter_(state));
    return card.build();
  }

  const contacts = getCompaniesContactsDirect_();
  if (contacts === null) {
    const errorSection = CardService.newCardSection().setHeader("Database Required");
    errorSection.addWidget(CardService.newTextParagraph()
      .setText("No connected contacts database found. Connect your database in Settings."));
    card.addSection(errorSection);
    card.setFixedFooter(buildCompaniesFooter_(state));
    return card.build();
  }

  const viewData = buildCompaniesViewData_(contacts, state);

  const companySection = CardService.newCardSection()
    .setHeader(`🏢 Companies (${viewData.totalCompanies})`);
  addCompaniesControls_(companySection, viewData);
  card.addSection(companySection);

  const filtersSection = CardService.newCardSection()
    .setHeader("Filters")
    .setCollapsible(true)
    .setNumUncollapsibleWidgets(1);
  addCompaniesFilterControls_(filtersSection, viewData);
  card.addSection(filtersSection);

  if (viewData.totalCompanies === 0) {
    const emptySection = CardService.newCardSection();
    emptySection.addWidget(CardService.newTextParagraph()
      .setText("No companies match the current filters.\nTry changing status or time window."));
    card.addSection(emptySection);
    card.setFixedFooter(buildCompaniesFooter_(viewData.state));
    return card.build();
  }

  const summarySection = CardService.newCardSection().setHeader("📊 Company Snapshot");
  addCompaniesSummary_(summarySection, viewData);
  card.addSection(summarySection);

  const contactsHeader = viewData.totalContacts > 0
    ? `👥 Contacts (${viewData.contactsStartIndex}-${viewData.contactsEndIndex} of ${viewData.totalContacts})`
    : "👥 Contacts";
  const contactsSection = CardService.newCardSection().setHeader(contactsHeader);
  addCompaniesContactsList_(contactsSection, viewData);
  addCompaniesContactPagination_(contactsSection, viewData);
  card.addSection(contactsSection);

  const notesSection = buildCompaniesNotesSection_(viewData);
  card.addSection(notesSection);

  card.setFixedFooter(buildCompaniesFooter_(viewData.state));
  return card.build();
}

/**
 * Refresh handler that always updates the current card.
 */
function refreshCompaniesHubCard(e) {
  const state = parseCompaniesState_(e);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(
      buildCompaniesHubCard({ parameters: serializeCompaniesState_(state) })
    ))
    .build();
}

/* ======================== STATE ======================== */

function getDefaultCompaniesState_() {
  return {
    companyKey: "",
    statusFilter: "allCompanies",
    contactView: "allSegments",
    sortBy: "recentActivity",
    timeWindow: "all",
    contactPage: 1,
    searchQuery: ""
  };
}

function parseCompaniesState_(e) {
  const state = getDefaultCompaniesState_();
  const params = (e && e.parameters) ? e.parameters : {};
  const formInput = (e && e.formInput) ? e.formInput : {};

  state.companyKey = String(params.companyKey || state.companyKey);
  state.statusFilter = String(params.statusFilter || state.statusFilter);
  state.contactView = String(params.contactView || state.contactView);
  state.sortBy = String(params.sortBy || state.sortBy);
  state.timeWindow = String(params.timeWindow || state.timeWindow);
  state.contactPage = clampPositiveInt_(params.contactPage, 1);
  state.searchQuery = String(params.searchQuery || state.searchQuery);

  if (String(params.paginationTarget || "") === "contact" && params.page) {
    state.contactPage = clampPositiveInt_(params.page, 1);
  }

  const companyFromForm = readSingleFormValue_(formInput.companiesCompanyKey);
  const statusFromForm = readSingleFormValue_(formInput.companiesStatusFilter);
  const contactViewFromForm = readSingleFormValue_(formInput.companiesContactView);
  const sortFromForm = readSingleFormValue_(formInput.companiesSortBy);
  const timeWindowFromForm = readSingleFormValue_(formInput.companiesTimeWindow);

  if (companyFromForm !== null) state.companyKey = String(companyFromForm);
  if (statusFromForm !== null) state.statusFilter = String(statusFromForm);
  if (contactViewFromForm !== null) state.contactView = String(contactViewFromForm);
  if (sortFromForm !== null) state.sortBy = String(sortFromForm);
  if (timeWindowFromForm !== null) state.timeWindow = String(timeWindowFromForm);

  if (!["allCompanies", "activeCompanies", "repliedCompanies", "needsFollowUpCompanies"].includes(state.statusFilter)) {
    state.statusFilter = "allCompanies";
  }
  if (!["allSegments", "needsFollowUp", "replied", "pausedCompleted", "active"].includes(state.contactView)) {
    state.contactView = "allSegments";
  }
  if (!["recentActivity", "mostContacts", "mostUnreplied"].includes(state.sortBy)) {
    state.sortBy = "recentActivity";
  }
  if (!["all", "7d", "30d", "90d"].includes(state.timeWindow)) {
    state.timeWindow = "all";
  }

  return state;
}

function serializeCompaniesState_(state, overrides) {
  const merged = Object.assign({}, state || getDefaultCompaniesState_(), overrides || {});
  return {
    companyKey: String(merged.companyKey || ""),
    statusFilter: String(merged.statusFilter || "allCompanies"),
    contactView: String(merged.contactView || "allSegments"),
    sortBy: String(merged.sortBy || "recentActivity"),
    timeWindow: String(merged.timeWindow || "all"),
    contactPage: String(clampPositiveInt_(merged.contactPage, 1)),
    searchQuery: String(merged.searchQuery || "")
  };
}

/* ======================== DATA READS (DIRECT) ======================== */

/**
 * Returns null when no database is connected.
 */
function getCompaniesContactsDirect_() {
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) return null;

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    console.error("getCompaniesContactsDirect_: openById failed: " + error);
    return null;
  }

  const contactsSheet = spreadsheet.getSheetByName(CONFIG.CONTACTS_SHEET_NAME);
  if (!contactsSheet) return [];

  const lastRow = contactsSheet.getLastRow();
  if (lastRow <= 1) return [];

  const numCols = Math.max(contactsSheet.getLastColumn(), Object.keys(CONTACT_COLS).length);
  const values = contactsSheet.getRange(2, 1, lastRow - 1, numCols).getValues();
  const contacts = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const email = String(row[CONTACT_COLS.EMAIL] || "").trim();
    const firstName = String(row[CONTACT_COLS.FIRST_NAME] || "").trim();
    if (!email && !firstName) continue;

    contacts.push({
      firstName: row[CONTACT_COLS.FIRST_NAME] || "",
      lastName: row[CONTACT_COLS.LAST_NAME] || "",
      email: email,
      company: row[CONTACT_COLS.COMPANY] || "",
      title: row[CONTACT_COLS.TITLE] || "",
      currentStep: parseInt(row[CONTACT_COLS.CURRENT_STEP], 10) || 1,
      lastEmailDate: row[CONTACT_COLS.LAST_EMAIL_DATE],
      nextStepDate: row[CONTACT_COLS.NEXT_STEP_DATE],
      status: row[CONTACT_COLS.STATUS] || "Active",
      notes: row[CONTACT_COLS.NOTES] || "",
      personalCalled: row[CONTACT_COLS.PERSONAL_CALLED] || "No",
      workCalled: row[CONTACT_COLS.WORK_CALLED] || "No",
      sequence: row[CONTACT_COLS.SEQUENCE] || "",
      priority: row[CONTACT_COLS.PRIORITY] || "",
      replyReceived: row[CONTACT_COLS.REPLY_RECEIVED] || "No",
      replyDate: row[CONTACT_COLS.REPLY_DATE] || "",
      rowIndex: i + 2
    });
  }

  return contacts;
}

function buildCompaniesViewData_(contacts, state) {
  const nowMs = new Date().getTime();
  const companyMap = {};

  for (const contact of contacts) {
    const companyName = normalizeCompanyName_(contact.company);
    const companyKey = normalizeCompanyKey_(companyName);
    const lastOutreachMs = toTimestampMs_(contact.lastEmailDate);
    const replyDateMs = toTimestampMs_(contact.replyDate);
    const replyReceived = String(contact.replyReceived || "No") === "Yes" ? "Yes" : "No";
    const callCount = (String(contact.personalCalled || "No") === "Yes" ? 1 : 0) +
      (String(contact.workCalled || "No") === "Yes" ? 1 : 0);
    const emailCount = estimateEmailCount_(contact, lastOutreachMs);
    const totalOutreach = emailCount + callCount;
    const needsFollowUp = computeNeedsFollowUp_(contact, replyReceived);

    if (!matchesTimeWindow_(lastOutreachMs, state.timeWindow, nowMs)) continue;

    if (!companyMap[companyKey]) {
      companyMap[companyKey] = {
        companyKey: companyKey,
        companyName: companyName,
        lastOutreachMs: 0,
        contacts: [],
        contactCount: 0,
        activeCount: 0,
        repliedCount: 0,
        needsFollowUpCount: 0,
        unrepliedCount: 0
      };
    }

    const company = companyMap[companyKey];
    company.contacts.push({
      email: contact.email,
      fullName: `${String(contact.firstName || "").trim()} ${String(contact.lastName || "").trim()}`.trim(),
      title: String(contact.title || ""),
      status: String(contact.status || ""),
      sequence: String(contact.sequence || ""),
      priority: String(contact.priority || ""),
      rowIndex: contact.rowIndex,
      lastOutreachMs: lastOutreachMs,
      replyDateMs: replyDateMs,
      replyReceived: replyReceived,
      needsFollowUp: needsFollowUp,
      emailCount: emailCount,
      callCount: callCount,
      totalOutreach: totalOutreach,
      notes: String(contact.notes || ""),
      notesPreview: truncateText(String(contact.notes || "").replace(/\s+/g, " ").trim(), 200),
      noteDateMs: extractNoteDateMs_(String(contact.notes || ""))
    });

    company.contactCount++;
    if (contact.status === "Active") company.activeCount++;
    if (replyReceived === "Yes") company.repliedCount++;
    if (needsFollowUp === "Yes") company.needsFollowUpCount++;
    if (replyReceived !== "Yes") company.unrepliedCount++;
    if (lastOutreachMs > company.lastOutreachMs) company.lastOutreachMs = lastOutreachMs;
  }

  const companies = Object.keys(companyMap)
    .map(k => companyMap[k])
    .filter(company => matchesCompanyFilter_(company, state.statusFilter));
  sortCompanies_(companies, state.sortBy);

  const totalCompanies = companies.length;

  let selectedCompanyKey = state.companyKey;
  const hasSelected = companies.some(c => c.companyKey === selectedCompanyKey);
  if (!hasSelected) {
    selectedCompanyKey = companies.length > 0 ? companies[0].companyKey : "";
  }

  const selectedCompany = companies.find(c => c.companyKey === selectedCompanyKey) || null;
  const sortedContacts = selectedCompany ? selectedCompany.contacts.slice() : [];
  sortContacts_(sortedContacts, state.sortBy);

  const groupedContacts = groupContactsForCompanyView_(sortedContacts);
  const selectedGroup = getContactsForView_(groupedContacts, state.contactView);
  const totalContacts = selectedGroup.length;
  const totalContactPages = state.contactView === "allSegments"
    ? 1
    : Math.max(1, Math.ceil(totalContacts / COMPANIES_CONTACT_PAGE_SIZE));
  const contactPage = state.contactView === "allSegments"
    ? 1
    : clampWithin_(state.contactPage, 1, totalContactPages);
  const contactsStartIndex = totalContacts === 0 ? 0 : ((contactPage - 1) * COMPANIES_CONTACT_PAGE_SIZE) + 1;
  const contactsEndIndex = state.contactView === "allSegments"
    ? totalContacts
    : Math.min(contactPage * COMPANIES_CONTACT_PAGE_SIZE, totalContacts);
  const contactsOnPage = state.contactView === "allSegments"
    ? selectedGroup
    : selectedGroup.slice(contactsStartIndex - 1, contactsEndIndex);

  const companyHealth = selectedCompany ? {
    needsFollowUpCount: selectedCompany.needsFollowUpCount,
    repliedCount: selectedCompany.repliedCount,
    lastTouchText: formatRelativeTime_(selectedCompany.lastOutreachMs)
  } : null;

  return {
    state: Object.assign({}, state, {
      companyKey: selectedCompanyKey,
      contactPage: contactPage
    }),
    totalCompanies: totalCompanies,
    companies: companies,
    selectedCompany: selectedCompany,
    allContacts: sortedContacts,
    groupedContacts: groupedContacts,
    contactsOnPage: contactsOnPage,
    totalContacts: totalContacts,
    totalContactPages: totalContactPages,
    contactsStartIndex: contactsStartIndex,
    contactsEndIndex: contactsEndIndex,
    companyHealth: companyHealth
  };
}

/* ======================== UI BUILDERS ======================== */

function addCompaniesControls_(section, viewData) {
  const state = viewData.state;
  const onChangeAction = CardService.newAction()
    .setFunctionName("refreshCompaniesHubCard")
    .setParameters(serializeCompaniesState_(state, { contactPage: 1 }));

  section.addWidget(CardService.newTextInput()
    .setFieldName("companiesSearchQuery")
    .setTitle("🔍 Search Companies")
    .setHint("Type to search...")
    .setValue(state.searchQuery || "")
    .setSuggestionsAction(CardService.newAction()
        .setFunctionName("suggestCompanies"))
    .setOnChangeAction(CardService.newAction()
        .setFunctionName("handleCompanySearch")
        .setParameters(serializeCompaniesState_(state, { contactPage: 1 }))));

  const companyDropdown = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setTitle("Company")
    .setFieldName("companiesCompanyKey")
    .setOnChangeAction(onChangeAction);

  if (viewData.companies.length === 0) {
    companyDropdown.addItem("No companies available", "", true);
  } else {
    for (const company of viewData.companies) {
      companyDropdown.addItem(
        `${company.companyName} (${company.contactCount})`,
        company.companyKey,
        state.companyKey === company.companyKey
      );
    }
  }
  section.addWidget(companyDropdown);
}

function addCompaniesFilterControls_(section, viewData) {
  const state = viewData.state;
  const onChangeAction = CardService.newAction()
    .setFunctionName("refreshCompaniesHubCard")
    .setParameters(serializeCompaniesState_(state, { contactPage: 1 }));

  const statusDropdown = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setTitle("Show")
    .setFieldName("companiesStatusFilter")
    .setOnChangeAction(onChangeAction);
  statusDropdown.addItem("All Companies", "allCompanies", state.statusFilter === "allCompanies");
  statusDropdown.addItem("Needs Follow-Up", "needsFollowUpCompanies", state.statusFilter === "needsFollowUpCompanies");
  statusDropdown.addItem("Replied Companies", "repliedCompanies", state.statusFilter === "repliedCompanies");
  statusDropdown.addItem("Active Companies", "activeCompanies", state.statusFilter === "activeCompanies");

  const contactViewDropdown = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setTitle("Contacts")
    .setFieldName("companiesContactView")
    .setOnChangeAction(onChangeAction);
  contactViewDropdown.addItem("All Segments", "allSegments", state.contactView === "allSegments");
  contactViewDropdown.addItem("Needs Follow-Up", "needsFollowUp", state.contactView === "needsFollowUp");
  contactViewDropdown.addItem("Replied", "replied", state.contactView === "replied");
  contactViewDropdown.addItem("Paused / Completed", "pausedCompleted", state.contactView === "pausedCompleted");
  contactViewDropdown.addItem("Active", "active", state.contactView === "active");

  const sortDropdown = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setTitle("Sort")
    .setFieldName("companiesSortBy")
    .setOnChangeAction(onChangeAction);
  sortDropdown.addItem("Recent Activity", "recentActivity", state.sortBy === "recentActivity");
  sortDropdown.addItem("Most Contacts", "mostContacts", state.sortBy === "mostContacts");
  sortDropdown.addItem("Most Unreplied", "mostUnreplied", state.sortBy === "mostUnreplied");

  const timeDropdown = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setTitle("Range")
    .setFieldName("companiesTimeWindow")
    .setOnChangeAction(onChangeAction);
  timeDropdown.addItem("All Time", "all", state.timeWindow === "all");
  timeDropdown.addItem("Last 7 Days", "7d", state.timeWindow === "7d");
  timeDropdown.addItem("Last 30 Days", "30d", state.timeWindow === "30d");
  timeDropdown.addItem("Last 90 Days", "90d", state.timeWindow === "90d");

  section.addWidget(statusDropdown);
  section.addWidget(contactViewDropdown);
  section.addWidget(sortDropdown);
  section.addWidget(timeDropdown);
}

/**
 * Returns type-ahead suggestions for the company search input.
 */
function suggestCompanies(e) {
  const query = String((e.formInput && e.formInput.companiesSearchQuery) || "").toLowerCase().trim();
  const contacts = getCompaniesContactsDirect_();
  const suggestions = CardService.newSuggestions();

  if (!contacts || !query) return CardService.newSuggestionsResponseBuilder().setSuggestions(suggestions).build();

  const seen = {};
  let count = 0;
  for (const contact of contacts) {
    const name = normalizeCompanyName_(contact.company);
    const key = normalizeCompanyKey_(name);
    if (seen[key] || !name) continue;
    seen[key] = true;
    if (name.toLowerCase().includes(query)) {
      suggestions.addSuggestion(name);
      if (++count >= 15) break;
    }
  }

  return CardService.newSuggestionsResponseBuilder().setSuggestions(suggestions).build();
}

/**
 * Handles company search submission -- finds matching company and refreshes card.
 */
function handleCompanySearch(e) {
  const query = String((e.formInput && e.formInput.companiesSearchQuery) || "").trim();
  const state = parseCompaniesState_(e);

  if (query) {
    const contacts = getCompaniesContactsDirect_();
    if (contacts) {
      const queryLower = query.toLowerCase();
      for (const contact of contacts) {
        const name = normalizeCompanyName_(contact.company);
        if (name.toLowerCase() === queryLower) {
          state.companyKey = normalizeCompanyKey_(name);
          state.searchQuery = query;
          break;
        }
      }
    }
  } else {
    state.searchQuery = "";
  }

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(
      buildCompaniesHubCard({ parameters: serializeCompaniesState_(state) })
    ))
    .build();
}

function addCompaniesSummary_(section, viewData) {
  const company = viewData.selectedCompany;
  if (!company) {
    section.addWidget(CardService.newTextParagraph().setText("Select a company above."));
    return;
  }

  const priorityIcon = company.needsFollowUpCount > 0 ? "⚠️ " : "";
  const lastOutreach = formatTimestamp_(company.lastOutreachMs);

  section.addWidget(CardService.newTextParagraph()
    .setText(
      `<b>${company.companyName}</b>\n` +
      `Last outreach: ${lastOutreach}`
    ));

  const statsLine =
    `<b>${company.contactCount}</b> contacts · ` +
    `<b>${company.activeCount}</b> active · ` +
    `<b>${company.repliedCount}</b> replied`;
  const followUpLine = company.needsFollowUpCount > 0
    ? `${priorityIcon}<b>${company.needsFollowUpCount}</b> need follow-up · ${company.unrepliedCount} unreplied`
    : `${company.unrepliedCount} unreplied · All caught up`;

  section.addWidget(CardService.newDecoratedText()
    .setText(statsLine)
    .setBottomLabel(followUpLine)
    .setWrapText(false));

  if (viewData.companyHealth) {
    const health = viewData.companyHealth;
    section.addWidget(CardService.newDecoratedText()
      .setText(`Health · Follow-up ${health.needsFollowUpCount} | Replied ${health.repliedCount} | Last ${health.lastTouchText}`)
      .setWrapText(false));

    if (health.needsFollowUpCount > 0) {
      section.addWidget(CardService.newButtonSet()
        .addButton(CardService.newTextButton()
          .setText("Review follow-ups")
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOnClickAction(CardService.newAction()
            .setFunctionName("refreshCompaniesHubCard")
            .setParameters(serializeCompaniesState_(viewData.state, {
              contactView: "needsFollowUp",
              contactPage: 1
            })))));
    } else {
      section.addWidget(CardService.newDecoratedText()
        .setText("✅ All caught up"));
    }
  }
}

function addCompaniesContactsList_(section, viewData) {
  if (viewData.state.contactView === "allSegments") {
    addSegmentedContactSections_(section, viewData);
    return;
  }

  const contacts = viewData.contactsOnPage;
  if (contacts.length === 0) {
    section.addWidget(CardService.newTextParagraph()
      .setText("No contacts match the selected contact view."));
    return;
  }

  for (let i = 0; i < contacts.length; i++) {
    addCompactContactCard_(section, contacts[i]);
    if (i < contacts.length - 1) {
      section.addWidget(CardService.newDivider());
    }
  }
}

function addCompaniesContactPagination_(section, viewData) {
  if (viewData.state.contactView !== "allSegments" && viewData.totalContactPages > 1) {
    addPaginationButtons(
      section,
      viewData.state.contactPage,
      viewData.totalContactPages,
      "refreshCompaniesHubCard",
      serializeCompaniesState_(viewData.state, {
        paginationTarget: "contact"
      })
    );
  }
}

/**
 * Builds the notes section as a collapsible accordion matching the contact view style.
 */
function buildCompaniesNotesSection_(viewData) {
  const contactsWithNotes = viewData.allContacts.filter(c => c.notes && c.notes.trim() !== "");
  const noteCount = contactsWithNotes.length;
  const notesSection = CardService.newCardSection()
    .setHeader(`📝 Company Notes (${noteCount})`);

  if (noteCount === 0) {
    notesSection.addWidget(CardService.newKeyValue()
      .setTopLabel("Notes")
      .setContent(viewData.selectedCompany ? viewData.selectedCompany.companyName : "No company")
      .setBottomLabel("No notes from contacts at this company."));
    return notesSection;
  }

  const sortedNotes = contactsWithNotes.slice().sort((a, b) => {
    const byDate = (b.noteDateMs || 0) - (a.noteDateMs || 0);
    if (byDate !== 0) return byDate;
    return (a.fullName || "").localeCompare(b.fullName || "");
  });

  for (let i = 0; i < sortedNotes.length; i++) {
    const contact = sortedNotes[i];
    const name = sanitizeForCard_(contact.fullName || "Unknown");
    const notes = sanitizeForCard_(contact.notes || "");
    const noteDate = contact.noteDateMs ? formatDate(new Date(contact.noteDateMs)) : "No date";
    const truncated = notes.length > 220 ? notes.substring(0, 220) + "..." : notes;
    const noteLabel = `${name} · ${noteDate}`;

    notesSection.addWidget(CardService.newKeyValue()
      .setTopLabel(noteLabel)
      .setContent("- " + (truncated || "(No note text)"))
      .setMultiline(true));

    if (i < sortedNotes.length - 1) {
      notesSection.addWidget(CardService.newDivider());
    }
  }

  return notesSection;
}

function getStatusIcon_(status) {
  if (status === "Active") return "🟢";
  if (status === "Paused") return "⏸️";
  if (status === "Completed") return "✅";
  if (status === "Unsubscribed") return "🚫";
  return "⚪";
}

function getPriorityIcon_(priority) {
  if (priority === "High") return "🔥";
  if (priority === "Medium") return "🟠";
  if (priority === "Low") return "⚪";
  return "";
}

function addSegmentedContactSections_(section, viewData) {
  const groups = viewData.groupedContacts;
  const segments = [
    { key: "needsFollowUp", title: "⚠️ Needs Follow-Up", contacts: groups.needsFollowUp },
    { key: "replied", title: "💬 Replied", contacts: groups.replied },
    { key: "pausedCompleted", title: "⏸️ Paused / ✅ Completed", contacts: groups.pausedCompleted },
    { key: "active", title: "🟢 Active", contacts: groups.active }
  ];

  let renderedAny = false;
  for (const segment of segments) {
    if (segment.contacts.length === 0) continue;
    renderedAny = true;

    section.addWidget(CardService.newTextParagraph()
      .setText(`<b>${segment.title} (${segment.contacts.length})</b>`));

    const limit = Math.min(segment.contacts.length, COMPANIES_SEGMENT_PREVIEW_LIMIT);
    for (let i = 0; i < limit; i++) {
      addCompactContactCard_(section, segment.contacts[i]);
      if (i < limit - 1) section.addWidget(CardService.newDivider());
    }

    if (segment.contacts.length > limit) {
      section.addWidget(CardService.newTextParagraph()
        .setText(`Showing ${limit} of ${segment.contacts.length}. Use Contact View filter to focus this segment.`));
    }
    section.addWidget(CardService.newDivider());
  }

  if (!renderedAny) {
    section.addWidget(CardService.newTextParagraph()
      .setText("No contacts to display in any segment."));
  }
}

function addCompactContactCard_(section, contact) {
  const name = contact.fullName || "Unnamed";
  const title = contact.title ? ` · ${contact.title}` : "";
  const priority = getPriorityIcon_(contact.priority);
  const chips = buildContactStatusChips_(contact);
  const metrics = `${formatTimestamp_(contact.lastOutreachMs)} · 📧${contact.emailCount} · 📞${contact.callCount}`;

  section.addWidget(CardService.newDecoratedText()
    .setTopLabel(`${priority} ${name}${title}`.trim())
    .setText(`${contact.email} · ${chips}`)
    .setBottomLabel(metrics)
    .setWrapText(false)
    .setOnClickAction(CardService.newAction()
      .setFunctionName("viewContactCard")
      .setParameters({ email: contact.email, editMode: "false" })));
}

function buildContactStatusChips_(contact) {
  const chips = [];
  chips.push(`${getStatusIcon_(contact.status)} ${contact.status}`);
  if (contact.replyReceived === "Yes") chips.push("💬");
  if (contact.needsFollowUp === "Yes") chips.push("⚠️");
  if (!contact.notes || !String(contact.notes).trim()) chips.push("📝");
  return chips.join(" | ");
}

function sanitizeForCard_(text) {
  return String(text || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
}

function buildCompaniesFooter_(state) {
  return CardService.newFixedFooter()
    .setPrimaryButton(CardService.newTextButton()
      .setText("← Main Menu")
      .setOnClickAction(CardService.newAction().setFunctionName("buildAddOn")));
}

/* ======================== HELPERS ======================== */

function isCompaniesModuleEnabled_() {
  return PropertiesService.getUserProperties().getProperty(COMPANIES_MODULE_ENABLED_PROPERTY) === "true";
}

function normalizeCompanyName_(companyName) {
  const trimmed = String(companyName || "").trim();
  return trimmed || "No Company";
}

function normalizeCompanyKey_(companyName) {
  return normalizeCompanyName_(companyName).toLowerCase().replace(/\s+/g, " ").trim();
}

function toTimestampMs_(value) {
  if (!value) return 0;
  if (value instanceof Date && !isNaN(value)) return value.getTime();
  if (typeof value === "number") {
    const d = new Date(value);
    return isNaN(d) ? 0 : d.getTime();
  }
  if (typeof value === "string") {
    const d = new Date(value);
    return isNaN(d) ? 0 : d.getTime();
  }
  return 0;
}

function formatTimestamp_(timestampMs) {
  if (!timestampMs || timestampMs <= 0) return "Never";
  return formatDate(new Date(timestampMs));
}

function estimateEmailCount_(contact, lastOutreachMs) {
  if (!lastOutreachMs || lastOutreachMs <= 0) return 0;
  const currentStep = parseInt(contact.currentStep, 10) || 1;
  return Math.max(1, currentStep - 1);
}

function computeNeedsFollowUp_(contact, replyReceived) {
  if (replyReceived === "Yes") return "No";
  if (String(contact.status || "") !== "Active") return "No";
  return isReadyForFollowUp_(contact.nextStepDate) ? "Yes" : "No";
}

function isReadyForFollowUp_(nextStepDateValue) {
  if (!nextStepDateValue) return true;
  const d = new Date(nextStepDateValue);
  if (isNaN(d)) return true;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return d <= today;
}

function matchesCompanyFilter_(company, statusFilter) {
  if (statusFilter === "activeCompanies") return company.activeCount > 0;
  if (statusFilter === "repliedCompanies") return company.repliedCount > 0;
  if (statusFilter === "needsFollowUpCompanies") return company.needsFollowUpCount > 0;
  return true;
}

function matchesTimeWindow_(lastOutreachMs, timeWindow, nowMs) {
  if (timeWindow === "all") return true;
  if (!lastOutreachMs || lastOutreachMs <= 0) return false;
  const daysLookup = { "7d": 7, "30d": 30, "90d": 90 };
  const days = daysLookup[timeWindow];
  if (!days) return true;
  const threshold = nowMs - (days * 24 * 60 * 60 * 1000);
  return lastOutreachMs >= threshold;
}

function sortCompanies_(companies, sortBy) {
  if (sortBy === "mostContacts") {
    companies.sort((a, b) =>
      (b.contactCount - a.contactCount) ||
      (b.lastOutreachMs - a.lastOutreachMs) ||
      a.companyName.localeCompare(b.companyName)
    );
    return;
  }

  if (sortBy === "mostUnreplied") {
    companies.sort((a, b) =>
      (b.unrepliedCount - a.unrepliedCount) ||
      (b.needsFollowUpCount - a.needsFollowUpCount) ||
      (b.lastOutreachMs - a.lastOutreachMs) ||
      a.companyName.localeCompare(b.companyName)
    );
    return;
  }

  companies.sort((a, b) =>
    (b.lastOutreachMs - a.lastOutreachMs) ||
    (b.contactCount - a.contactCount) ||
    a.companyName.localeCompare(b.companyName)
  );
}

function sortContacts_(contacts, sortBy) {
  if (sortBy === "mostContacts") {
    contacts.sort((a, b) =>
      (b.totalOutreach - a.totalOutreach) ||
      (b.lastOutreachMs - a.lastOutreachMs) ||
      a.fullName.localeCompare(b.fullName)
    );
    return;
  }

  if (sortBy === "mostUnreplied") {
    contacts.sort((a, b) =>
      ((a.replyReceived === "Yes") - (b.replyReceived === "Yes")) ||
      ((b.needsFollowUp === "Yes") - (a.needsFollowUp === "Yes")) ||
      (b.lastOutreachMs - a.lastOutreachMs) ||
      a.fullName.localeCompare(b.fullName)
    );
    return;
  }

  contacts.sort((a, b) =>
    (b.lastOutreachMs - a.lastOutreachMs) ||
    a.fullName.localeCompare(b.fullName)
  );
}

function groupContactsForCompanyView_(contacts) {
  const grouped = {
    needsFollowUp: [],
    replied: [],
    pausedCompleted: [],
    active: []
  };

  for (const contact of contacts) {
    if (contact.needsFollowUp === "Yes") {
      grouped.needsFollowUp.push(contact);
    }
    if (contact.replyReceived === "Yes") {
      grouped.replied.push(contact);
    }
    if (contact.status === "Paused" || contact.status === "Completed" || contact.status === "Unsubscribed") {
      grouped.pausedCompleted.push(contact);
    }
    if (contact.status === "Active") {
      grouped.active.push(contact);
    }
  }

  return grouped;
}

function getContactsForView_(groupedContacts, contactView) {
  if (contactView === "needsFollowUp") return groupedContacts.needsFollowUp;
  if (contactView === "replied") return groupedContacts.replied;
  if (contactView === "pausedCompleted") return groupedContacts.pausedCompleted;
  if (contactView === "active") return groupedContacts.active;
  // allSegments uses all contacts in existing sort order
  return groupedContacts.needsFollowUp
    .concat(groupedContacts.replied.filter(c => c.needsFollowUp !== "Yes"))
    .concat(groupedContacts.active.filter(c => c.needsFollowUp !== "Yes" && c.replyReceived !== "Yes"))
    .concat(groupedContacts.pausedCompleted.filter(c => c.replyReceived !== "Yes"));
}

function extractNoteDateMs_(notesText) {
  const text = String(notesText || "");
  const match = text.match(/\[(\d{2})\/(\d{2})\/(\d{2})\]/);
  if (!match) return 0;

  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10) - 1;
  const year = 2000 + parseInt(match[3], 10);
  const d = new Date(year, month, day);
  return isNaN(d) ? 0 : d.getTime();
}

function formatRelativeTime_(timestampMs) {
  if (!timestampMs || timestampMs <= 0) return "Never";
  const now = new Date().getTime();
  const diffMs = Math.max(0, now - timestampMs);
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (days === 0) return "Today";
  if (days === 1) return "1d";
  return `${days}d`;
}

function clampPositiveInt_(value, fallback) {
  const parsed = parseInt(value, 10);
  if (isNaN(parsed) || parsed < 1) return fallback;
  return parsed;
}

function clampWithin_(value, minValue, maxValue) {
  const parsed = clampPositiveInt_(value, minValue);
  if (parsed < minValue) return minValue;
  if (parsed > maxValue) return maxValue;
  return parsed;
}

function readSingleFormValue_(value) {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) return value.length > 0 ? value[0] : null;
  return value;
}

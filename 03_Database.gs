/**
 * FILE: Database Setup and Management
 * 
 * PURPOSE:
 * Handles all database (Google Sheets) setup, initialization, schema management,
 * and connection management. Creates required sheets with proper headers and validation.
 * 
 * KEY FUNCTIONS:
 * - showConnectDatabaseForm() - UI for connecting to database
 * - connectToDatabase() - Connect to existing spreadsheet
 * - createNewDatabase() - Create new spreadsheet
 * - setupDatabase() - Initialize database structure
 * - setupContactsSheet() - Configure Contacts sheet
 * - setupLogsSheet() - Configure Logs sheet
 * - logAction() - Write action logs
 * 
 * DEPENDENCIES:
 * - 01_Config.gs: CONFIG, CONTACT_COLS, INDUSTRY_OPTIONS
 * - 06_SequenceData.gs: getAvailableSequences, createSequenceSheet
 * 
 * @version 2.3
 */

/* ======================== DATABASE CONNECTION UI ======================== */

/**
 * Shows the form to connect to a database
 */
function showConnectDatabaseForm() {
  const card = CardService.newCardBuilder();

  // Add header
  card.setHeader(CardService.newCardHeader()
      .setTitle("Connect to Database")
      .setImageUrl("https://www.gstatic.com/images/icons/material/system/1x/storage_black_48dp.png"));

  const formSection = CardService.newCardSection();

  // NEW: Prominent "Create New Database" as primary action
  formSection.addWidget(CardService.newTextParagraph()
      .setText("👋 <b>First time here?</b> Let us create your database automatically."));

  formSection.addWidget(CardService.newButtonSet()
      .addButton(CardService.newTextButton()
          .setText("🚀 Create My Database (Recommended)")
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setOnClickAction(CardService.newAction()
              .setFunctionName("createNewDatabase"))));

  formSection.addWidget(CardService.newTextParagraph()
      .setText("\n<i>Or connect to an existing database:</i>"));

  formSection.addWidget(CardService.newTextInput()
      .setFieldName("spreadsheetIdOrUrl")
      .setTitle("Spreadsheet ID or Full URL")
      .setHint("Paste the full URL or just the ID"));

  formSection.addWidget(CardService.newButtonSet()
      .addButton(CardService.newTextButton()
          .setText("Connect to Existing")
          .setOnClickAction(CardService.newAction()
              .setFunctionName("connectToDatabase"))));

  card.addSection(formSection);

  // --- Recent Databases Section ---
  const recentDatabases = getRecentDatabases();
  if (recentDatabases.length > 0) {
    const recentSection = CardService.newCardSection()
        .setHeader("📋 Recent Databases")
        .setCollapsible(true)
        .setNumUncollapsibleWidgets(1);
    
    recentSection.addWidget(CardService.newTextParagraph()
        .setText("Quick reconnect to a previously used database:"));
    
    for (const db of recentDatabases) {
      recentSection.addWidget(CardService.newDecoratedText()
          .setTopLabel(db.name)
          .setText(db.id.substring(0, 20) + "...")
          .setBottomLabel("Last used: " + db.lastUsed)
          .setOnClickAction(CardService.newAction()
              .setFunctionName("quickConnectToDatabase")
              .setParameters({ spreadsheetId: db.id })));
    }
    
    card.addSection(recentSection);
  }

  // Navigation section
  const navSection = CardService.newCardSection();
  navSection.addWidget(CardService.newTextButton()
      .setText("Back")
      .setOnClickAction(CardService.newAction()
          .setFunctionName("buildAddOn")));

  card.addSection(navSection);

  return card.build();
}

/* ======================== DATABASE DISCONNECT ======================== */

/**
 * Shows confirmation before disconnecting database
 */
function showDisconnectConfirmation() {
  const card = CardService.newCardBuilder();
  
  card.setHeader(CardService.newCardHeader()
      .setTitle("⚠️ Disconnect Database?")
      .setImageUrl("https://www.gstatic.com/images/icons/material/system/1x/warning_amber_48dp.png"));
  
  const section = CardService.newCardSection();
  
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  let dbName = "Unknown";
  try {
    if (spreadsheetId) {
      dbName = SpreadsheetApp.openById(spreadsheetId).getName();
    }
  } catch (e) {
    dbName = "Error accessing database";
  }
  
  section.addWidget(CardService.newTextParagraph()
      .setText(`<b>Current Database:</b> ${dbName}\n\n` +
               `This will disconnect the add-on from your database.\n\n` +
               `<b>Your data will NOT be deleted</b> - you can reconnect anytime using the same spreadsheet ID.`));
  
  section.addWidget(CardService.newButtonSet()
      .addButton(CardService.newTextButton()
          .setText("🔌 Disconnect")
          .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
          .setBackgroundColor("#ea4335")
          .setOnClickAction(CardService.newAction()
              .setFunctionName("disconnectDatabase")))
      .addButton(CardService.newTextButton()
          .setText("Cancel")
          .setOnClickAction(CardService.newAction()
              .setFunctionName("buildSettingsCard"))));
  
  card.addSection(section);
  
  return card.build();
}

/**
 * Disconnects from the current database and saves it to history
 */
function disconnectDatabase() {
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  
  // Save to history before disconnecting
  if (spreadsheetId) {
    saveToRecentDatabases(spreadsheetId);
  }
  
  // Clear connection
  PropertiesService.getUserProperties().deleteProperty("SPREADSHEET_ID");
  PropertiesService.getUserProperties().deleteProperty("SKIP_WIZARD");
  PropertiesService.getUserProperties().deleteProperty("DEMO_CONTACTS_ADDED");
  
  logAction("Database Disconnect", "Disconnected from database: " + spreadsheetId);
  
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification()
      .setText("Database disconnected. You can reconnect anytime."))
    .setNavigation(CardService.newNavigation()
      .popToRoot()
      .updateCard(buildAddOn()))
    .build();
}

/* ======================== DATABASE HISTORY ======================== */

/**
 * Gets the list of recently used databases
 * @returns {Array<{id: string, name: string, lastUsed: string}>}
 */
function getRecentDatabases() {
  const historyJson = PropertiesService.getUserProperties().getProperty("DATABASE_HISTORY");
  if (!historyJson) return [];
  
  try {
    const history = JSON.parse(historyJson);
    // Filter out current database and verify access
    const currentId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
    return history.filter(db => db.id !== currentId);
  } catch (e) {
    return [];
  }
}

/**
 * Saves a database to the recent history
 * @param {string} spreadsheetId The spreadsheet ID to save
 */
function saveToRecentDatabases(spreadsheetId) {
  if (!spreadsheetId) return;
  
  let dbName = "Unknown Database";
  try {
    dbName = SpreadsheetApp.openById(spreadsheetId).getName();
  } catch (e) {
    // Can't access, but still save for reference
  }
  
  const historyJson = PropertiesService.getUserProperties().getProperty("DATABASE_HISTORY");
  let history = [];
  try {
    history = historyJson ? JSON.parse(historyJson) : [];
  } catch (e) {
    history = [];
  }
  
  // Remove if already exists
  history = history.filter(db => db.id !== spreadsheetId);
  
  // Add to front
  history.unshift({
    id: spreadsheetId,
    name: dbName,
    lastUsed: new Date().toLocaleDateString()
  });
  
  // Keep only last 5
  history = history.slice(0, 5);
  
  PropertiesService.getUserProperties().setProperty("DATABASE_HISTORY", JSON.stringify(history));
}

/**
 * Quick connect to a database from history
 */
function quickConnectToDatabase(e) {
  const spreadsheetId = e.parameters.spreadsheetId;
  
  if (!spreadsheetId) {
    return createNotification("Invalid database ID.");
  }
  
  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const spreadsheetName = spreadsheet.getName();
    
    // Save current to history before switching
    const currentId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
    if (currentId && currentId !== spreadsheetId) {
      saveToRecentDatabases(currentId);
    }
    
    // Set new connection
    PropertiesService.getUserProperties().setProperty("SPREADSHEET_ID", spreadsheetId);
    
    logAction("Database Connection", "Quick-connected to: " + spreadsheetName);
    
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification()
        .setText("Connected to " + spreadsheetName + "!"))
      .setNavigation(CardService.newNavigation()
        .popToRoot()
        .updateCard(buildAddOn()))
      .build();
    
  } catch (error) {
    return createNotification("Error connecting: " + error.message + ". The database may have been deleted or you've lost access.");
  }
}

/* ======================== DATABASE CONNECTION ======================== */

/**
 * Connects to an existing database
 * Accepts either a spreadsheet ID or a full Google Sheets URL
 */
function connectToDatabase(e) {
  const input = e.formInput.spreadsheetIdOrUrl || e.formInput.spreadsheetId || "";

  if (!input || !input.trim()) {
    return createNotification("Please enter a spreadsheet ID or URL.");
  }

  // Extract the ID from URL or use as-is if it's already an ID
  const spreadsheetId = extractSpreadsheetIdFromUrl(input.trim());
  
  if (!spreadsheetId) {
    return createNotification("Could not extract a valid spreadsheet ID. Please check the URL or ID.");
  }

  try {
    // Verify spreadsheet and access
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const spreadsheetName = spreadsheet.getName(); // Get name for logging

    // Save current to history before switching
    const currentId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
    if (currentId && currentId !== spreadsheetId) {
      saveToRecentDatabases(currentId);
    }

    // Check for required sheets
    let sheetsToCreate = [];

    if (!spreadsheet.getSheetByName(CONFIG.CONTACTS_SHEET_NAME)) {
      sheetsToCreate.push(CONFIG.CONTACTS_SHEET_NAME);
    }

    if (!spreadsheet.getSheetByName(CONFIG.TEMPLATES_SHEET_NAME)) {
      sheetsToCreate.push(CONFIG.TEMPLATES_SHEET_NAME);
    }

    if (!spreadsheet.getSheetByName(CONFIG.LOGS_SHEET_NAME)) {
      sheetsToCreate.push(CONFIG.LOGS_SHEET_NAME);
    }

    // Save the spreadsheet ID
    PropertiesService.getUserProperties().setProperty("SPREADSHEET_ID", spreadsheetId);

    // Create missing sheets if needed
    if (sheetsToCreate.length > 0) {
      logAction("Database Setup", `Connecting to ${spreadsheetName}. Creating missing sheets: ${sheetsToCreate.join(', ')}`);
      // Call setupDatabase which handles sheet creation and returns an ActionResponse
      return setupDatabase(); // setupDatabase handles navigation/notification
    }

    logAction("Database Connection", "Connected to existing database: " + spreadsheetName + " (ID: " + spreadsheetId + ")");

    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification()
        .setText("Connected to database successfully!"))
      .setNavigation(CardService.newNavigation()
        .updateCard(buildAddOn())) // Rebuild the main card now that we're connected
      .build();

  } catch (error) {
     console.error("Error connecting to database ID " + spreadsheetId + ": " + error);
     PropertiesService.getUserProperties().deleteProperty("SPREADSHEET_ID"); // Clear invalid ID
     logAction("Error", "Error connecting to database: " + error.message);
    return createNotification("Error connecting to database: Spreadsheet ID might be incorrect or you lack permission. Details: " + error.message);
  }
}

/**
 * Extracts spreadsheet ID from a Google Sheets URL or returns the ID if already provided
 * @param {string} urlOrId - The full URL or just the ID
 * @returns {string|null} - The extracted spreadsheet ID or null if invalid
 */
function extractSpreadsheetIdFromUrl(urlOrId) {
  if (!urlOrId) return null;
  
  // If it's already just the ID (alphanumeric, -, _), return it
  if (/^[a-zA-Z0-9_-]+$/.test(urlOrId) && urlOrId.length > 20) {
    return urlOrId;
  }
  
  // Try to extract from various Google Sheets URL formats
  // Format 1: https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit
  // Format 2: https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit#gid=0
  // Format 3: https://docs.google.com/spreadsheets/d/SPREADSHEET_ID
  const patterns = [
    /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/,  // Standard format
    /\/d\/([a-zA-Z0-9_-]+)/,                  // Shorter format
    /[-\w]{25,}/                               // Just look for a long alphanumeric string
  ];
  
  for (const pattern of patterns) {
    const match = urlOrId.match(pattern);
    if (match) {
      return match[1] || match[0];
    }
  }
  
  return null;
}

/**
 * Creates a new database
 */
function createNewDatabase() {
  try {
    // Create a new spreadsheet
    const spreadsheet = SpreadsheetApp.create(CONFIG.SPREADSHEET_NAME);
    const spreadsheetId = spreadsheet.getId();
    const spreadsheetName = spreadsheet.getName();

    // Save the spreadsheet ID
    PropertiesService.getUserProperties().setProperty("SPREADSHEET_ID", spreadsheetId);

    // AUTO-POPULATE user info from Google account
    const userEmail = Session.getActiveUser().getEmail();
    const userName = userEmail.split('@')[0].replace(/[._]/g, ' ');
    // Capitalize first letter of each word
    const capitalizedName = userName.split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
    PropertiesService.getUserProperties().setProperty("SENDER_NAME", capitalizedName);

    logAction("Database Setup", `Created new database: ${spreadsheetName} (ID: ${spreadsheetId})`);

    // Set up the database structure (sheets and headers)
    // setupDatabase handles the navigation/notification on completion
    return setupDatabase();

  } catch (error) {
    console.error("Error creating new database: " + error);
    logAction("Error", "Error creating new database: " + error.message);
    PropertiesService.getUserProperties().deleteProperty("SPREADSHEET_ID"); // Clean up if creation failed
    return createNotification("Error creating database: " + error.message);
  }
}

/* ======================== DATABASE SETUP ======================== */

/**
 * Sets up the database structure with required sheets
 */
function setupDatabase() {
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
   if (!spreadsheetId) {
       logAction("Error", "setupDatabase called without SPREADSHEET_ID set.");
       return createNotification("Database setup failed: No spreadsheet ID found.");
   }

  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    let setupPerformed = false;

    // Set up Contacts sheet if it doesn't exist
    let contactsSheet = spreadsheet.getSheetByName(CONFIG.CONTACTS_SHEET_NAME);
    if (!contactsSheet) {
      contactsSheet = spreadsheet.insertSheet(CONFIG.CONTACTS_SHEET_NAME);
      setupContactsSheet(contactsSheet);
      logAction("Database Setup", `Created and set up sheet: ${CONFIG.CONTACTS_SHEET_NAME}`);
      setupPerformed = true;
    } else {
        // Optionally: Verify headers if sheet exists? For now, assume it's okay.
        console.log(`Sheet ${CONFIG.CONTACTS_SHEET_NAME} already exists.`);
    }

    // Set up a single default sequence sheet with generic templates
    const defaultSequenceName = "B2B Outreach";
    const success = createSequenceSheet(defaultSequenceName);
    if (success) {
      setupPerformed = true;
    }

    // Set up Logs sheet if it doesn't exist
    let logsSheet = spreadsheet.getSheetByName(CONFIG.LOGS_SHEET_NAME);
    if (!logsSheet) {
      logsSheet = spreadsheet.insertSheet(CONFIG.LOGS_SHEET_NAME);
      setupLogsSheet(logsSheet);
      logAction("Database Setup", `Created and set up sheet: ${CONFIG.LOGS_SHEET_NAME}`);
      setupPerformed = true;
    } else {
        console.log(`Sheet ${CONFIG.LOGS_SHEET_NAME} already exists.`);
    }

    if (setupPerformed) {
        logAction("Database Setup", "Database structure verified/updated successfully.");
        SpreadsheetApp.flush(); // Ensure sheet creation is committed
        
        // Add demo contacts for first-time users
        addDemoContactsIfNeeded();
    }

    // Show simple success notification and go to dashboard
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification()
        .setText("✅ Database ready! Demo contact added."))
      .setNavigation(CardService.newNavigation()
        .updateCard(buildAddOn()))
      .build();

  } catch (error) {
     console.error("Error setting up database: " + error);
     logAction("Error", "Error setting up database structure: " + error.message);
    return createNotification("Error setting up database: " + error.message);
  }
}

/* ======================== SHEET SETUP FUNCTIONS ======================== */

/**
 * Sets up the Contacts sheet with all required headers, formatting, and data validation.
 * This is the complete version including THREAD_ID, LABELED, and REPLY tracking columns.
 */
function setupContactsSheet(sheet) {
  // Set all headers in the correct order
  const headers = [
    "First Name", "Last Name", "Email", "Company", "Title",
    "Current Step", "Last Email Date", "Next Step Date", "Status", "Notes",
    "Personal Phone", "Work Phone", "Personal Called", "Work Called",
    "Priority", "Tags", "Sequence", "Industry", "Step 1 Subject", 
    "Step 1 Sent Message ID", "Thread ID", "Labeled",
    "Reply Received", "Reply Date"
  ];

  // Write headers to the first row and make them bold
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
  sheet.setFrozenRows(1);

  // Highlight important/required columns in yellow so users know they're essential
  const importantColumns = [
    CONTACT_COLS.FIRST_NAME + 1,    // First Name
    CONTACT_COLS.EMAIL + 1,          // Email
    CONTACT_COLS.CURRENT_STEP + 1,   // Step #
    CONTACT_COLS.STATUS + 1,         // Status
    CONTACT_COLS.SEQUENCE + 1        // Sequence
  ];
  const yellowBackground = "#FFF59D"; // Light yellow for visibility
  importantColumns.forEach(col => {
    sheet.getRange(1, col).setBackground(yellowBackground);
  });

  // Set specific column widths for better readability
  sheet.autoResizeColumn(1); // First Name
  sheet.autoResizeColumn(2); // Last Name
  sheet.setColumnWidth(CONTACT_COLS.EMAIL + 1, 250);
  sheet.setColumnWidth(CONTACT_COLS.COMPANY + 1, 150);
  sheet.setColumnWidth(CONTACT_COLS.TITLE + 1, 150);
  sheet.setColumnWidth(CONTACT_COLS.NOTES + 1, 300); 
  sheet.setColumnWidth(CONTACT_COLS.TAGS + 1, 200);
  sheet.setColumnWidth(CONTACT_COLS.SEQUENCE + 1, 200);
  sheet.setColumnWidth(CONTACT_COLS.INDUSTRY + 1, 150);
  sheet.setColumnWidth(CONTACT_COLS.STEP1_SUBJECT + 1, 250);
  sheet.setColumnWidth(CONTACT_COLS.STEP1_SENT_MESSAGE_ID + 1, 250);
  sheet.setColumnWidth(CONTACT_COLS.THREAD_ID + 1, 250); // Set width for Thread ID
  sheet.setColumnWidth(CONTACT_COLS.LABELED + 1, 70);    // Set width for Labeled
  sheet.setColumnWidth(CONTACT_COLS.REPLY_RECEIVED + 1, 100); // Set width for Reply Received
  sheet.setColumnWidth(CONTACT_COLS.REPLY_DATE + 1, 150);     // Set width for Reply Date

  // --- Add Data Validation Rules ---

  // Status column validation
  const statusRange = sheet.getRange(2, CONTACT_COLS.STATUS + 1, sheet.getMaxRows() - 1, 1);
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(["Active", "Paused", "Completed", "Unsubscribed"], true)
    .setAllowInvalid(false)
    .build();
  statusRange.setDataValidation(statusRule);

  // Call status columns validation (Yes/No)
  const personalCalledRange = sheet.getRange(2, CONTACT_COLS.PERSONAL_CALLED + 1, sheet.getMaxRows() - 1, 1);
  const workCalledRange = sheet.getRange(2, CONTACT_COLS.WORK_CALLED + 1, sheet.getMaxRows() - 1, 1);
  const callRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(["Yes", "No"], true)
    .setAllowInvalid(false)
    .build();
  personalCalledRange.setDataValidation(callRule);
  workCalledRange.setDataValidation(callRule);

  // Priority column validation (High/Medium/Low)
  const priorityRange = sheet.getRange(2, CONTACT_COLS.PRIORITY + 1, sheet.getMaxRows() - 1, 1);
  const priorityRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(["High", "Medium", "Low"], true)
    .setAllowInvalid(false)
    .build();
  priorityRange.setDataValidation(priorityRule);

  // Sequence column validation (dynamic)
  const sequenceRange = sheet.getRange(2, CONTACT_COLS.SEQUENCE + 1, sheet.getMaxRows() - 1, 1);
  const availableSequences = getAvailableSequences();
  if (availableSequences.length > 0) {
    const sequenceRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(availableSequences, true)
      .setAllowInvalid(false) // Sequence is required
      .build();
    sequenceRange.setDataValidation(sequenceRule);
  }

  // Industry column validation
  const industryRange = sheet.getRange(2, CONTACT_COLS.INDUSTRY + 1, sheet.getMaxRows() - 1, 1);
  const industryRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(INDUSTRY_OPTIONS, true)
    .setAllowInvalid(true) // Allow empty values
    .build();
  industryRange.setDataValidation(industryRule);

  // Labeled column validation (Yes/No)
  const labeledRange = sheet.getRange(2, CONTACT_COLS.LABELED + 1, sheet.getMaxRows() - 1, 1);
  const labeledRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(["Yes", "No"], true)
    .setAllowInvalid(false)
    .build();
  labeledRange.setDataValidation(labeledRule);

  // Reply Received column validation (Yes/No)
  const replyReceivedRange = sheet.getRange(2, CONTACT_COLS.REPLY_RECEIVED + 1, sheet.getMaxRows() - 1, 1);
  const replyReceivedRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(["Yes", "No"], true)
    .setAllowInvalid(false)
    .build();
  replyReceivedRange.setDataValidation(replyReceivedRule);

  // --- Set Number Formats ---

  // Format specific columns as Plain Text to prevent auto-formatting issues
  sheet.getRange(2, CONTACT_COLS.PERSONAL_PHONE + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("@");
  sheet.getRange(2, CONTACT_COLS.WORK_PHONE + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("@");
  sheet.getRange(2, CONTACT_COLS.TAGS + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("@");
  sheet.getRange(2, CONTACT_COLS.SEQUENCE + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("@");
  sheet.getRange(2, CONTACT_COLS.INDUSTRY + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("@");
  sheet.getRange(2, CONTACT_COLS.STEP1_SUBJECT + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("@");
  sheet.getRange(2, CONTACT_COLS.STEP1_SENT_MESSAGE_ID + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("@");
  sheet.getRange(2, CONTACT_COLS.THREAD_ID + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("@");
  sheet.getRange(2, CONTACT_COLS.LABELED + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("@");
  sheet.getRange(2, CONTACT_COLS.REPLY_RECEIVED + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("@");

  // Format date columns for correct date handling
  sheet.getRange(2, CONTACT_COLS.LAST_EMAIL_DATE + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("yyyy-mm-dd h:mm:ss");
  sheet.getRange(2, CONTACT_COLS.NEXT_STEP_DATE + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("yyyy-mm-dd");
  sheet.getRange(2, CONTACT_COLS.REPLY_DATE + 1, sheet.getMaxRows() - 1, 1).setNumberFormat("yyyy-mm-dd h:mm:ss");
}

/**
 * Sets up the Logs sheet for tracking actions
 */
function setupLogsSheet(sheet) {
  // Set headers
  const headers = ["Timestamp", "Action", "Details", "User"];
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
  sheet.setFrozenRows(1);

  // Auto-resize columns
  for (let i = 1; i <= headers.length; i++) {
    sheet.autoResizeColumn(i);
  }
   // Format timestamp column
   sheet.getRange(2, 1, sheet.getMaxRows() -1, 1).setNumberFormat("yyyy-mm-dd h:mm:ss");
}

/* ======================== LOGGING ======================== */

/**
 * Adds 10 demo contacts on first database setup - ready to send at Step 1
 * This demonstrates bulk email processing capability during onboarding
 */
function addDemoContactsIfNeeded() {
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) return;
  
  // Check if we've already added demo contacts
  if (PropertiesService.getUserProperties().getProperty("DEMO_CONTACTS_ADDED") === "true") {
    return;
  }
  
  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const contactsSheet = spreadsheet.getSheetByName(CONFIG.CONTACTS_SHEET_NAME);
    
    if (!contactsSheet || contactsSheet.getLastRow() > 1) {
      // Sheet doesn't exist or already has contacts
      return;
    }
    
    // 10 demo contacts at Step 1, ready to send immediately
    // Varied companies, titles, and industries to show bulk processing power
    // Uses B2B Outreach which is created by default
    const demoContacts = [
      ["Sarah", "Johnson", "sarah.johnson@example.com", "Acme Corp", "VP of Sales",
       1, "", "", "Active", "Demo contact - will be auto-deleted",
       "", "", "No", "No", "High", "demo1",
       "B2B Outreach", "SaaS / B2B Tech", "", "", "", "No", "No", ""],
      
      ["Michael", "Chen", "michael.chen@example.com", "TechStart Inc", "CTO",
       1, "", "", "Active", "Demo contact - will be auto-deleted",
       "", "", "No", "No", "High", "demo2",
       "B2B Outreach", "Enterprise Software", "", "", "", "No", "No", ""],
      
      ["Emily", "Williams", "emily.williams@example.com", "Growth Labs", "Marketing Director",
       1, "", "", "Active", "Demo contact - will be auto-deleted",
       "", "", "No", "No", "Medium", "demo3",
       "B2B Outreach", "Marketing Agency", "", "", "", "No", "No", ""],
      
      ["David", "Rodriguez", "david.rodriguez@example.com", "CloudBase Systems", "CEO",
       1, "", "", "Active", "Demo contact - will be auto-deleted",
       "", "", "No", "No", "High", "demo4",
       "B2B Outreach", "Cloud Infrastructure", "", "", "", "No", "No", ""],
      
      ["Jessica", "Kim", "jessica.kim@example.com", "DataFlow Analytics", "Product Manager",
       1, "", "", "Active", "Demo contact - will be auto-deleted",
       "", "", "No", "No", "Medium", "demo5",
       "B2B Outreach", "Data Analytics", "", "", "", "No", "No", ""],
      
      ["James", "Thompson", "james.thompson@example.com", "Innovate Partners", "Managing Director",
       1, "", "", "Active", "Demo contact - will be auto-deleted",
       "", "", "No", "No", "High", "demo6",
       "B2B Outreach", "Consulting", "", "", "", "No", "No", ""],
      
      ["Amanda", "Davis", "amanda.davis@example.com", "ScaleUp Ventures", "Head of Operations",
       1, "", "", "Active", "Demo contact - will be auto-deleted",
       "", "", "No", "No", "Medium", "demo7",
       "B2B Outreach", "Venture Capital", "", "", "", "No", "No", ""],
      
      ["Robert", "Martinez", "robert.martinez@example.com", "Enterprise Solutions", "Sales Director",
       1, "", "", "Active", "Demo contact - will be auto-deleted",
       "", "", "No", "No", "Medium", "demo8",
       "B2B Outreach", "Enterprise Software", "", "", "", "No", "No", ""],
      
      ["Lisa", "Anderson", "lisa.anderson@example.com", "Digital First Media", "CMO",
       1, "", "", "Active", "Demo contact - will be auto-deleted",
       "", "", "No", "No", "High", "demo9",
       "B2B Outreach", "Digital Marketing", "", "", "", "No", "No", ""],
      
      ["Kevin", "Taylor", "kevin.taylor@example.com", "FutureTech Labs", "Engineering Lead",
       1, "", "", "Active", "Demo contact - will be auto-deleted",
       "", "", "No", "No", "Medium", "demo10",
       "B2B Outreach", "SaaS / B2B Tech", "", "", "", "No", "No", ""]
    ];
    
    contactsSheet.getRange(2, 1, demoContacts.length, demoContacts[0].length).setValues(demoContacts);
    SpreadsheetApp.flush();
    
    PropertiesService.getUserProperties().setProperty("DEMO_CONTACTS_ADDED", "true");
    logAction("Demo Setup", "Added 10 demo contacts for onboarding bulk demo");
    
  } catch (error) {
    console.error("Error adding demo contacts: " + error);
  }
}

/**
 * Deletes ALL demo contacts from the database after user completes the demo
 * Removes any contact with @example.com email
 */
function deleteDemoContact(demoEmail) {
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) return;
  
  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const contactsSheet = spreadsheet.getSheetByName(CONFIG.CONTACTS_SHEET_NAME);
    
    if (!contactsSheet) return;
    
    const data = contactsSheet.getDataRange().getValues();
    let deletedCount = 0;
    
    // Find and delete ALL demo contact rows (iterate backwards to handle row shifts)
    for (let i = data.length - 1; i >= 1; i--) {
      const email = data[i][CONTACT_COLS.EMAIL];
      if (email && email.toString().toLowerCase().includes("example.com")) {
        contactsSheet.deleteRow(i + 1); // +1 for 1-based row index
        deletedCount++;
      }
    }
    
    if (deletedCount > 0) {
      SpreadsheetApp.flush();
      logAction("Demo Cleanup", `Auto-deleted ${deletedCount} demo contact(s) after bulk demo`);
    }
  } catch (error) {
    console.error("Error deleting demo contacts: " + error);
  }
}

/**
 * Logs an action to the Logs sheet
 */
function logAction(action, details) {
  const spreadsheetId = PropertiesService.getUserProperties().getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) {
    console.log("Log Action Skipped: No database connected.");
    return;
  }

  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const logsSheet = spreadsheet.getSheetByName(CONFIG.LOGS_SHEET_NAME);

    if (!logsSheet) {
       console.error("Log Action Failed: Logs sheet not found.");
      return; // Logs sheet doesn't exist
    }

    const user = Session.getActiveUser() ? Session.getActiveUser().getEmail() : "Unknown User"; // Handle cases where user might not be available (e.g., triggers)
    const timestamp = new Date();

    // Append row at the first empty row
    logsSheet.appendRow([timestamp, action, details, user]);

  } catch (error) {
    console.error("Error logging action '" + action + "': " + error.toString());
    // Avoid creating infinite loops by trying to log the logging error
  }
}


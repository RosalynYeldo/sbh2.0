# ATA — Autonomous Telemetry Audit

ATA is a real-time operations dashboard designed to intercept and evaluate delivery fraud patterns. Delivery drivers use the driver application simulator to log outcome events, while an automated, client-side Gemini AI Risk Engine audits disputed proximity metrics against historical driver flags before routing issues to the operations console.

##  Live Demo & Repository
* **Repository Link:** [PASTE_YOUR_PUBLIC_GITHUB_REPO_URL_HERE]

---

## 🛠️ Local Setup Instructions

Follow these quick steps to get the application running locally on your computer:

### 1. Clone the Project
Open your local terminal and clone this repository down to your computer:

### 2. Configure Your Environment Credentials
Because API access credentials are kept private via .gitignore, you must establish a local configuration script to talk to the AI engine:

Locate the file named config.js in the root folder.

Duplicate or rename that file to exactly config.js.

Open config.js in your editor and swap out the placeholder value with your live Gemini API key:

JavaScript
window.CONFIG = {
  GEMINI_API_KEY: "YOUR_ACTUAL_GEMINI_API_KEY_HERE"
};


### 3. Launch the Application
Since this project is built entirely on vanilla front-end systems (HTML, CSS, JavaScript, and Leaflet mapping modules), it runs entirely in the browser without any massive dependency installations:

Simply open your project folder and double-click index.html to run it directly inside your preferred browser.

Alternative (Recommended): If using VS Code, right-click index.html and select Open with Live Server to preserve optimal local runtime lifecycle persistence.

### Verification Steps (How to Test the App)
To verify that the application and its background telemetry processing loops are fully operational, follow this test workflow:

Driver App Simulator:

Navigate to the Driver App tab.

Click and drag any driver icon on the Leaflet map away from its target customer to simulate a wide geospatial displacement.

Select a reason from the dropdown and hit Confirm RTO or Confirm Delivered. This commits a telemetric coordinate record to the local browser database (IndexedDB).

Customer Portal Concerns:

Switch over to the Customer Portal tab.

Toggle the view dropdown to the customer target you manipulated during Step 1.

Check a baseline dispute flag (e.g., My order was not delivered) and click Submit Concern.

You will see a live loading state indicating that the engine is auditing transaction logs via the Gemini API.

Executive Audit Ledger Console:

Open the Executive Console tab.

Review the ledger payload card. The AI system will display an operation risk assessment (FRAUD_CONFIRMED, SUSPICIOUS_CLAIM, or DISMISS_CLAIM), a localized evaluation confidence metric, and an itemized telemetry distance offset matrix calculated right from your map manipulation bounds!

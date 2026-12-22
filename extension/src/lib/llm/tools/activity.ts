export function getToolActivityLabel(toolName: string): string {
  switch (toolName) {
    case "webSearch":
      return "Searching the web...";
    case "webFetch":
      return "Reading web page...";
    case "getPageContent":
      return "Reading page content...";
    case "captureScreenshot":
      return "Capturing page screenshot...";
    case "getPageInfo":
      return "Checking page information...";
    case "status":
      return "Checking computer status...";
    case "runCommand":
      return "Running a command...";
    case "power":
      return "Changing computer state...";
    case "readJob":
      return "Reading job output...";
    case "readConsole":
      return "Reading console output...";
    case "openConsole":
      return "Opening the console...";
    case "controlConsole":
      return "Switching console control...";
    case "openDisplay":
      return "Opening the display...";
    case "openPreview":
      return "Opening the preview...";
    case "listJobs":
      return "Listing computer jobs...";
    case "writeJob":
    case "writeConsole":
      return "Sending terminal input...";
    case "signalJob":
      return "Sending signal to job...";
    case "fetchLocal":
      return "Checking guest server...";
    case "shareFiles":
      return "Preparing downloads...";
    default:
      return "Working...";
  }
}

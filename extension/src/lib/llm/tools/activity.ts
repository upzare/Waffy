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
    case "computerRun":
      return "Starting a Linux command...";
    case "computerControl":
      return "Changing the computer's power state...";
    case "computerRead":
    case "computerConsole":
      return "Reading terminal output...";
    case "computerOpenConsole":
      return "Opening the console...";
    case "computerOpenDisplay":
      return "Opening the display...";
    case "computerJobs":
      return "Listing computer jobs...";
    case "computerInput":
      return "Sending terminal input...";
    case "computerSignal":
      return "Stopping a command...";
    case "computerFetch":
      return "Checking the guest server...";
    default:
      return "Working...";
  }
}

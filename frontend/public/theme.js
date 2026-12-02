// Restore the saved appearance before the frontend styles can paint.
try {
  if (localStorage.getItem("govverify.theme") === "light") {
    document.documentElement.dataset.theme = "light";
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", "#faf9ff");
  }
  if (localStorage.getItem("govverify.motion") === "paused") {
    document.documentElement.dataset.motion = "paused";
  }
} catch {
  // Dark remains the default when browser storage is unavailable.
}

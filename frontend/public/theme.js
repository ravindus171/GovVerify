// Restore the saved appearance before the frontend styles can paint.
try {
  if (localStorage.getItem("govverify.theme") === "light") {
    document.documentElement.dataset.theme = "light";
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", "#fcfbfe");
  }
} catch {
  // Dark remains the default when browser storage is unavailable.
}

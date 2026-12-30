// Runs before the first paint (classic script in the head), so the chosen theme shows without a flash.
try {
  const theme = localStorage.getItem('taareeb-theme')
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
} catch {}

const toggle = document.querySelector('.menu-toggle');
const nav = document.querySelector('.main-nav');
const header = toggle?.closest('.site-header');
const brand = header?.querySelector('.brand');

if (header && toggle && nav && brand) {
  const minimumNavigationGap = 32;
  let layoutFrame = 0;

  const updateNavigationLayout = () => {
    if (layoutFrame) cancelAnimationFrame(layoutFrame);
    layoutFrame = requestAnimationFrame(() => {
      layoutFrame = 0;
      if (header.classList.contains('nav-collapsed')) {
        header.classList.remove('nav-collapsed');
      }

      const headerStyle = getComputedStyle(header);
      const horizontalPadding =
        parseFloat(headerStyle.paddingLeft) + parseFloat(headerStyle.paddingRight);
      const availableWidth = header.clientWidth - horizontalPadding;
      const requiredWidth =
        brand.getBoundingClientRect().width + nav.scrollWidth + minimumNavigationGap;
      const shouldCollapse = requiredWidth > availableWidth;

      header.classList.toggle('nav-collapsed', shouldCollapse);
      if (!shouldCollapse && nav.classList.contains('open')) {
        nav.classList.remove('open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', 'Open menu');
      }
    });
  };

  if ('ResizeObserver' in window) {
    const navigationObserver = new ResizeObserver(updateNavigationLayout);
    navigationObserver.observe(header);
    navigationObserver.observe(brand);
    navigationObserver.observe(nav);
  }

  const navigationContentObserver = new MutationObserver(updateNavigationLayout);
  navigationContentObserver.observe(nav, { childList: true, subtree: true });
  window.addEventListener('resize', updateNavigationLayout, { passive: true });
  document.fonts?.ready.then(updateNavigationLayout);
  updateNavigationLayout();
}

toggle?.addEventListener('click', () => {
  const isOpen = nav.classList.toggle('open');
  toggle.setAttribute('aria-expanded', String(isOpen));
  toggle.setAttribute('aria-label', isOpen ? 'Close menu' : 'Open menu');
});
nav?.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
  nav.classList.remove('open');
  toggle?.setAttribute('aria-expanded', 'false');
  toggle?.setAttribute('aria-label', 'Open menu');
}));
document.querySelector('#year').textContent = String(new Date().getFullYear());

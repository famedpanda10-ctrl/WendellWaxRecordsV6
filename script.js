const toggle = document.querySelector('.menu-toggle');
const nav = document.querySelector('.main-nav');
const header = toggle?.closest('.site-header');
const brand = header?.querySelector('.brand');

if (header && toggle && nav && brand) {
  const minimumNavigationGap = 32;
  let layoutFrame = 0;

  const updateNavigationLayout = () => {
    if (layoutFrame) return;
    layoutFrame = requestAnimationFrame(() => {
      layoutFrame = 0;
      const measuredNav = nav.cloneNode(true);
      measuredNav.removeAttribute('id');
      measuredNav.removeAttribute('aria-label');
      measuredNav.classList.remove('open');
      measuredNav.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
      measuredNav.style.cssText =
        'position:fixed;top:0;left:-100000px;display:flex;flex-direction:row;width:max-content;visibility:hidden;pointer-events:none';
      document.body.append(measuredNav);
      const navigationWidth = measuredNav.getBoundingClientRect().width;
      measuredNav.remove();

      const headerStyle = getComputedStyle(header);
      const horizontalPadding =
        parseFloat(headerStyle.paddingLeft) + parseFloat(headerStyle.paddingRight);
      const availableWidth = header.clientWidth - horizontalPadding;
      const requiredWidth =
        brand.getBoundingClientRect().width + navigationWidth + minimumNavigationGap;
      const shouldCollapse = requiredWidth > availableWidth;

      const isCollapsed = header.classList.contains('nav-collapsed');
      if (shouldCollapse !== isCollapsed) {
        header.classList.toggle('nav-collapsed', shouldCollapse);
      }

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

  const closeNavigation = () => {
    nav.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open menu');
  };

  document.addEventListener('pointerdown', event => {
    if (nav.classList.contains('open') && !header.contains(event.target)) {
      closeNavigation();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('open')) {
      closeNavigation();
      toggle.focus();
    }
  });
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
const yearElement = document.querySelector('#year');
if (yearElement) yearElement.textContent = String(new Date().getFullYear());

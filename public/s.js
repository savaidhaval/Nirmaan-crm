// Token is read from the URL path: /s/<token>
    const token = location.pathname.split('/').pop();
    const btn = document.getElementById('btn-open');
    const msg = document.getElementById('msg');

    btn.addEventListener('click', () => {
      location.href = '/s/' + encodeURIComponent(token) + '/file';
    });
    // no logo uploaded yet: hide the broken picture
    const logo = document.getElementById('logo'), hideLogo = () => { logo.style.display = 'none'; };
    if (logo.complete && !logo.naturalWidth) hideLogo(); else logo.addEventListener('error', hideLogo);

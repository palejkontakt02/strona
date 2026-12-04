(function () {
  'use strict';

  var isTouch = window.matchMedia('(hover: none)').matches;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* HERO ENTRANCE */
  requestAnimationFrame(function () {
    requestAnimationFrame(function () {
      document.body.classList.add('ready');
    });
  });

  /* SCROLL PROGRESS + PARALLAX */
  var progressBar = document.getElementById('scroll-progress');
  var heroImgWrap = document.getElementById('hero-img-wrap');
  function onScroll() {
    var docH = document.documentElement.scrollHeight - window.innerHeight;
    var progress = docH > 0 ? (window.scrollY / docH) * 100 : 0;
    if (progressBar) progressBar.style.width = progress.toFixed(1) + '%';
    if (heroImgWrap && !reduceMotion) {
      heroImgWrap.style.transform = 'translateY(' + (window.scrollY * 0.25) + 'px)';
    }
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* MARQUEE — build duplicated list for seamless loop */
  var track = document.getElementById('marquee-track');
  if (track) {
    var marqueeItems = ['SIŁA', 'MOBILNOŚĆ', 'TECHNIKA', 'WYTRZYMAŁOŚĆ', 'REGENERACJA', 'DYSCYPLINA'];
    var marqueeHtml = '';
    for (var m = 0; m < 2; m++) {
      marqueeItems.forEach(function (word) {
        marqueeHtml += '<span>' + word + '</span><span>·</span>';
      });
    }
    track.innerHTML = marqueeHtml;
  }

  /* NAV ACTIVE LINK + SECTION REVEALS */
  var navLinks = document.querySelectorAll('.nav-link');
  var sectionClassMap = {
    about: 'about-visible',
    gallery: 'gallery-visible',
    offer: 'offer-visible',
    reviews: 'reviews-visible',
    contact: 'contact-visible'
  };
  var statsAnimated = false;

  function revealAll() {
    Object.keys(sectionClassMap).forEach(function (k) { document.body.classList.add(sectionClassMap[k]); });
    if (!statsAnimated) { statsAnimated = true; animateStats(); }
  }

  var observer = null;
  if (typeof window.IntersectionObserver === 'function') {
    observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      var key = entry.target.getAttribute('data-section');
      if (!key || !entry.isIntersecting) return;

      if (key !== 'stats') {
        navLinks.forEach(function (link) {
          link.classList.toggle('active', link.getAttribute('data-key') === key);
        });
      }

      if (sectionClassMap[key]) {
        document.body.classList.add(sectionClassMap[key]);
      }

      if (key === 'stats' && !statsAnimated) {
        statsAnimated = true;
        animateStats();
      }
    });
    }, { threshold: 0.1 });

    document.querySelectorAll('[data-section]').forEach(function (el) {
      observer.observe(el);
    });
  } else {
    // starsza przeglądarka bez IntersectionObserver: pokaż wszystko od razu
    revealAll();
  }

  /* NAV SMOOTH SCROLL */
  document.querySelectorAll('.nav-link, .nav-cta, a[href^="#"]').forEach(function (link) {
    link.addEventListener('click', function (e) {
      var href = link.getAttribute('href');
      if (!href || href.charAt(0) !== '#' || href.length < 2) return;
      var target = document.getElementById(href.slice(1));
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
        if (target.id === 'main') target.focus({ preventScroll: true });
      }
    });
  });

  /* STATS COUNTER */
  function animateStats() {
    var statEls = document.querySelectorAll('.stat-value');
    if (reduceMotion) {
      statEls.forEach(function (el) {
        var t = parseFloat(el.getAttribute('data-target'));
        var sfx = el.getAttribute('data-suffix') || '';
        el.textContent = t + sfx;
      });
      return;
    }
    var duration = 1400;
    var start = performance.now();
    function tick(now) {
      var t = Math.min(1, (now - start) / duration);
      var eased = 1 - Math.pow(1 - t, 3);
      statEls.forEach(function (el) {
        var target = parseFloat(el.getAttribute('data-target'));
        var suffix = el.getAttribute('data-suffix') || '';
        var val = Math.round(target * eased);
        el.textContent = suffix === ':1' ? val + ':1' : val + suffix;
      });
      if (t < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  /* TILT EFFECT (gallery + plan cards) */
  function attachTilt(el, opts) {
    opts = opts || {};
    var maxTilt = opts.maxTilt || 6;
    var scale = opts.scale || 1.04;
    el.addEventListener('mousemove', function (e) {
      var rect = el.getBoundingClientRect();
      var x = (e.clientX - rect.left) / rect.width - 0.5;
      var y = (e.clientY - rect.top) / rect.height - 0.5;
      el.style.transform = 'perspective(900px) rotateX(' + (y * -maxTilt).toFixed(2) + 'deg) rotateY(' + (x * maxTilt).toFixed(2) + 'deg) scale3d(' + scale + ',' + scale + ',' + scale + ')';
    });
    el.addEventListener('mouseleave', function () {
      el.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) scale3d(1,1,1)';
    });
  }
  if (!isTouch) {
    document.querySelectorAll('.gallery-item, .plan-card').forEach(function (el) {
      attachTilt(el);
    });
  }

  /* LIGHTBOX */
  var lightbox = document.getElementById('lightbox');
  var lightboxImg = document.getElementById('lightbox-img');
  if (lightbox && lightboxImg) {
    var lightboxCloseBtn = document.getElementById('lightbox-close');
    var lastFocused = null;
    var openLightbox = function (item) {
      var thumb = item.querySelector('img');
      lastFocused = document.activeElement;
      lightboxImg.src = item.getAttribute('data-src');
      lightboxImg.alt = thumb ? thumb.alt : '';
      lightbox.classList.add('open');
      if (lightboxCloseBtn) lightboxCloseBtn.focus();
    };
    document.querySelectorAll('.gallery-item').forEach(function (item) {
      item.addEventListener('click', function () { openLightbox(item); });
      item.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openLightbox(item);
        }
      });
    });
    var closeLightbox = function () {
      if (!lightbox.classList.contains('open')) return;
      lightbox.classList.remove('open');
      if (lastFocused) lastFocused.focus();
    };
    lightbox.addEventListener('click', closeLightbox);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'Tab' && lightbox.classList.contains('open')) {
        e.preventDefault();
        if (lightboxCloseBtn) lightboxCloseBtn.focus();
      }
    });
    if (lightboxCloseBtn) {
      lightboxCloseBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        closeLightbox();
      });
    }
  }

  /* REVIEWS CAROUSEL */
  var reviewsTrack = document.getElementById('reviews-track');
  if (reviewsTrack) {
    var reviewCards = reviewsTrack.querySelectorAll('.review-card');
    var dotsWrap = document.getElementById('review-dots');
    var reviewIndex = 0;
    var reviewTimer = null;

    reviewCards.forEach(function (_, i) {
      var dot = document.createElement('button');
      dot.setAttribute('aria-label', 'Opinia ' + (i + 1));
      dot.addEventListener('click', function () { goToReview(i); });
      dotsWrap.appendChild(dot);
    });
    var dots = dotsWrap.querySelectorAll('button');

    var renderReview = function () {
      reviewsTrack.style.transform = 'translateX(-' + reviewIndex + '00%)';
      dots.forEach(function (d, i) {
        d.classList.toggle('active', i === reviewIndex);
        if (i === reviewIndex) d.setAttribute('aria-current', 'true');
        else d.removeAttribute('aria-current');
      });
      reviewCards.forEach(function (card, i) {
        card.setAttribute('aria-hidden', i === reviewIndex ? 'false' : 'true');
      });
    };
    var goToReview = function (i) {
      reviewIndex = i;
      renderReview();
      restartAutoplay();
    };
    var nextReview = function () {
      reviewIndex = (reviewIndex + 1) % reviewCards.length;
      renderReview();
    };
    var prevReview = function () {
      reviewIndex = (reviewIndex - 1 + reviewCards.length) % reviewCards.length;
      renderReview();
    };
    var reviewsPaused = false;
    var restartAutoplay = function () {
      if (reviewTimer) clearInterval(reviewTimer);
      reviewTimer = null;
      if (reduceMotion || reviewsPaused) return;
      reviewTimer = setInterval(nextReview, 6000);
    };
    // Autoplay zatrzymuje sie, gdy uzytkownik najedzie mysza lub przejdzie klawiatura (WCAG 2.2.2)
    var carousel = reviewsTrack.closest('.reviews-carousel');
    if (carousel) {
      var pause = function () { reviewsPaused = true; restartAutoplay(); };
      var resume = function () { reviewsPaused = false; restartAutoplay(); };
      carousel.addEventListener('mouseenter', pause);
      carousel.addEventListener('mouseleave', resume);
      carousel.addEventListener('focusin', pause);
      carousel.addEventListener('focusout', function (e) {
        if (!carousel.contains(e.relatedTarget)) resume();
      });
    }

    var reviewNextBtn = document.getElementById('review-next');
    var reviewPrevBtn = document.getElementById('review-prev');
    if (reviewNextBtn) reviewNextBtn.addEventListener('click', function () { nextReview(); restartAutoplay(); });
    if (reviewPrevBtn) reviewPrevBtn.addEventListener('click', function () { prevReview(); restartAutoplay(); });

    renderReview();
    restartAutoplay();
  }

  /* CONTACT FORM — wysyłka do skryptu Google Apps Script (Gmail + arkusz Google), patrz apps-script/README.md. */
  var FORM_ENDPOINT = 'https://script.google.com/macros/s/AKfycby_h8HNtazMxGJG6s1aeZipsh9MyQ0-s3TrrgJUFI7cJvY3lwoWbsebgM8mqoV6zHQ/exec';
  var form = document.getElementById('contact-form');
  if (form) {

    function showFormMessage(kind, text) {
      var existing = form.querySelector('.form-note, .form-error');
      if (existing) existing.remove();
      var el = document.createElement('div');
      el.className = kind;
      el.setAttribute('role', kind === 'form-error' ? 'alert' : 'status');
      el.textContent = text;
      form.appendChild(el);
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var btn = form.querySelector('button[type="submit"]');
      var originalText = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Wysyłam';
      btn.setAttribute('aria-busy', 'true');

      function resetButton() {
        btn.removeAttribute('aria-busy');
        setTimeout(function () {
          btn.disabled = false;
          btn.textContent = originalText;
        }, 3000);
      }

      fetch(FORM_ENDPOINT, { method: 'POST', body: new URLSearchParams(new FormData(form)) })
        .then(function (res) {
          if (!res.ok) throw new Error('bad status');
          return res.json();
        })
        .then(function (data) {
          if (!data || data.ok !== true) throw new Error('script error');
          btn.textContent = 'Zgłoszenie wysłane ✓';
          showFormMessage('form-note', 'Dziękuję, mam Twoje zgłoszenie. Odezwę się w ciągu 24 godzin.');
          form.reset();
        })
        .catch(function () {
          showFormMessage('form-error', 'Nie udało się wysłać. Spróbuj jeszcze raz albo napisz: kontakt@sebastianpalej.pl lub zadzwoń: 534 701 788.');
        })
        .then(resetButton, resetButton);
    });
  }
})();

/* COOKIE CONSENT + WARUNKOWE LADOWANIE GOOGLE ANALYTICS */
(function () {
  'use strict';

  var CONSENT_KEY = 'cookie_consent';
  var GA_ID = 'G-1C15FJWJRJ';
  var banner = document.getElementById('cookie-banner');
  var acceptBtn = document.getElementById('cookie-accept');
  var rejectBtn = document.getElementById('cookie-reject');

  function loadAnalytics() {
    if (window.gaScriptLoaded) return;
    window.gaScriptLoaded = true;
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(script);
    window.dataLayer = window.dataLayer || [];
    function gtag() { window.dataLayer.push(arguments); }
    window.gtag = gtag;
    gtag('js', new Date());
    gtag('config', GA_ID);
  }

  function showBanner() {
    if (banner) banner.classList.add('visible');
  }

  function hideBanner() {
    if (banner) banner.classList.remove('visible');
  }

  var consent = null;
  try { consent = localStorage.getItem(CONSENT_KEY); } catch (e) {}

  if (consent === 'accepted') {
    loadAnalytics();
  } else if (consent !== 'rejected') {
    showBanner();
  }

  if (acceptBtn) {
    acceptBtn.addEventListener('click', function () {
      try { localStorage.setItem(CONSENT_KEY, 'accepted'); } catch (e) {}
      loadAnalytics();
      hideBanner();
    });
  }
  function deleteGaCookies() {
    var names = document.cookie.split(';');
    var hosts = [location.hostname, '.' + location.hostname];
    var parts = location.hostname.split('.');
    if (parts.length > 2) hosts.push('.' + parts.slice(-2).join('.'));
    names.forEach(function (c) {
      var name = c.split('=')[0].replace(/^\s+|\s+$/g, '');
      if (name === '_ga' || name.indexOf('_ga_') === 0 || name === '_gid') {
        hosts.forEach(function (h) {
          document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=' + h;
        });
        document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
      }
    });
  }

  if (rejectBtn) {
    rejectBtn.addEventListener('click', function () {
      var hadAnalytics = !!window.gaScriptLoaded;
      try { localStorage.setItem(CONSENT_KEY, 'rejected'); } catch (e) {}
      deleteGaCookies();
      hideBanner();
      // wycofanie zgody: przeładuj, żeby skrypt Analytics przestał działać w tej karcie
      if (hadAnalytics) location.reload();
    });
  }

  document.querySelectorAll('.cookie-manage-link').forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      try { localStorage.removeItem(CONSENT_KEY); } catch (err) {}
      showBanner();
    });
  });
})();

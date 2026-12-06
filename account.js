const accountDb = window.supabaseClient;
const account = id => document.getElementById(id);
const accountStatus = account("account-status");
const accountLogin = account("account-login");
const accountRecovery = account("account-recovery");
const accountMember = account("account-member");
const records = window.WendellRecords;
const accountParams = new URLSearchParams(location.search);
const requestedRecord = accountParams.get("save");
const hasIntent = accountParams.has("return") || records.validId(requestedRecord);
const accountRedirect = hasIntent
  ? records.accountUrl(requestedRecord, accountParams.get("return"))
  : new URL("account.html", location.href);
let accountVersion = 0;
let activeAccountSession = null;
const recoveryRequested = new URLSearchParams(location.hash.slice(1)).get("type") === "recovery";

async function performAccountAction(control, task) {
  control.disabled = true;
  accountStatus.textContent = "Working…";
  try {
    await task();
  } catch (error) {
    accountStatus.textContent = error.message || "The request could not be completed. Please try again.";
  } finally {
    control.disabled = false;
  }
}

function safePhoto(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

const notificationPageSize = 20;
let notificationPage = 0;

async function loadNotifications(page, version = accountVersion) {
  const previous = account("account-notification-prev");
  const next = account("account-notification-next");
  const label = account("account-notification-page");
  const list = account("account-notification-list");
  previous.disabled = true;
  next.disabled = true;
  try {
    const start = page * notificationPageSize;
    const { data, count, error } = await accountDb.from("wishlist_notifications")
      .select("record_label,created_at,read_at", { count: "exact" })
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(start, start + notificationPageSize - 1);
    if (version !== accountVersion) return;
    if (error) throw error;
    const pages = Math.max(1, Math.ceil((count ?? 0) / notificationPageSize));
    if (page >= pages) return loadNotifications(pages - 1, version);
    notificationPage = page;
    list.replaceChildren();
    for (const notice of data || []) {
      const row = document.createElement("li");
      row.textContent = `${notice.read_at ? "" : "Unread · "}${new Date(notice.created_at).toLocaleDateString()}: ${notice.record_label} became available online.`;
      list.append(row);
    }
    label.textContent = count ? `Page ${page + 1} of ${pages}` : "No notifications yet.";
    account("account-notification-pages").hidden = false;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pages;
  } catch {
    if (version !== accountVersion) return;
    label.textContent = "Notification history could not be loaded.";
    account("account-notification-pages").hidden = false;
    previous.disabled = notificationPage === 0;
    next.disabled = false;
  }
}

async function renderAccount(session, recovery = false) {
  const version = ++accountVersion;
  activeAccountSession = session;
  account("account-auth").hidden = Boolean(session);
  accountMember.hidden = !session || recovery;
  accountRecovery.hidden = !recovery;
  account("account-retry").hidden = true;
  account("account-identity").textContent = session?.user.email || "";
  account("account-wishlist-summary").textContent = "";
  account("account-notification-list").replaceChildren();
  account("account-notification-pages").hidden = true;
  notificationPage = 0;
  account("account-notification-count").textContent = "";
  account("account-mark-read").hidden = true;
  if (!session || recovery) {
    account("account-settings-form").reset();
    account("account-name").textContent = "Profile";
    account("account-created").textContent = "";
    account("account-recent-list").replaceChildren();
    const picture = account("account-picture");
    picture.removeAttribute("src");
    picture.hidden = true;
    return;
  }

  const metadata = session.user.user_metadata || {};
  account("account-name").textContent = metadata.display_name || "Profile";
  account("account-display-name").value = metadata.display_name || "";
  account("account-settings-email").value = session.user.email || "";
  account("account-photo-url").value = safePhoto(metadata.picture_url);
  account("account-notify").checked = metadata.wishlist_notifications === true;
  account("account-created").textContent = session.user.created_at
    ? `Member since ${new Date(session.user.created_at).toLocaleDateString()}` : "";
  const picture = account("account-picture");
  picture.removeAttribute("src");
  picture.hidden = true;
  const photo = safePhoto(metadata.picture_url);
  if (photo) {
    picture.onload = () => { if (version === accountVersion) picture.hidden = false; };
    picture.onerror = () => { picture.hidden = true; };
    picture.src = photo;
  }
  const recent = account("account-recent-list");
  recent.replaceChildren();
  for (const record of records.recent()) {
    const row = document.createElement("li");
    const link = document.createElement("a");
    link.href = `product.html?id=${encodeURIComponent(record.id)}`;
    link.textContent = record.title;
    row.append(link);
    recent.append(row);
  }
  if (!recent.children.length) {
    const row = document.createElement("li");
    row.textContent = "No records viewed on this device yet.";
    recent.append(row);
  }

  try {
    const imported = await records.importLegacy(session.user.id);
    if (version !== accountVersion) return;
    if (imported.failed || imported.blocked) {
      accountStatus.textContent = imported.blocked
        ? "Those browser saves are pending for another account."
        : "Your earlier browser saves are still on this device. You can retry the sync.";
      account("account-retry").hidden = imported.blocked;
    } else if (imported.count) {
      accountStatus.textContent = `Synced ${imported.count} previously saved records.`;
    }
    if (hasIntent && !imported.failed) {
      if (records.validId(requestedRecord)) await records.saveProduct(session.user.id, requestedRecord);
      if (version !== accountVersion) return;
      const target = accountParams.get("return") === "product" && records.validId(requestedRecord)
        ? `product.html?id=${encodeURIComponent(requestedRecord)}` : "wishlist.html";
      location.replace(target);
      return;
    }
    const [{ data }, unread] = await Promise.all([
      accountDb.rpc("wishlist_page"),
      accountDb.from("wishlist_notifications").select("id", { count: "exact", head: true }).is("read_at", null),
      loadNotifications(0, version)
    ]);
    if (version !== accountVersion) return;
    if (data?.entries) {
      account("account-wishlist-summary").textContent = `${data.total} saved records · ${data.available} with available matches · ${data.collected} collected`;
    }
    account("account-notification-count").textContent = unread.error
      ? "Unread count unavailable." : `${unread.count ?? 0} unread notifications`;
    account("account-mark-read").hidden = Boolean(unread.error || !unread.count);
  } catch {
    if (version === accountVersion) {
      accountStatus.textContent = "Your wishlist could not be updated. You can retry the sync.";
      account("account-retry").hidden = false;
    }
  }
}

if (!accountDb?.auth) {
  account("account-auth").hidden = true;
  accountStatus.textContent = "Record accounts are being set up. You can still browse the site as a guest.";
} else {
  accountLogin.addEventListener("submit", event => {
    event.preventDefault();
    const button = event.submitter;
    if (!button || !account("account-email").reportValidity()) return;
    const email = account("account-email").value.trim();
    const password = account("account-password").value;
    performAccountAction(button, async () => {
      if (button.value === "reset") {
        const { error } = await accountDb.auth.resetPasswordForEmail(email, {
          redirectTo: new URL("account.html", location.href).href
        });
        if (error) throw error;
        accountStatus.textContent = "If the address has an account, a reset link will be sent.";
      } else {
        const { error } = await accountDb.auth.signInWithPassword({ email, password });
        if (error) throw new Error("Sign-in failed. Check your email and password.");
        accountLogin.reset();
        accountStatus.textContent = "Signed in.";
      }
    });
  });

  account("account-password-toggle").addEventListener("click", event => {
    const password = account("account-password");
    const reveal = password.type === "password";
    password.type = reveal ? "text" : "password";
    event.currentTarget.textContent = reveal ? "Hide password" : "Show password";
  });
  account("account-register").addEventListener("submit", event => {
    event.preventDefault();
    if (!event.submitter) return;
    performAccountAction(event.submitter, async () => {
      const password = account("register-password").value;
      if (password !== account("register-confirm").value) throw new Error("Passwords must match.");
      const { data, error } = await accountDb.auth.signUp({
        email: account("register-email").value.trim(), password,
        options: { emailRedirectTo: accountRedirect.href }
      });
      if (error) throw error;
      event.target.reset();
      accountStatus.textContent = data.session ? "Account created." : "Check your email for the confirmation link.";
    });
  });
  account("account-notification-prev").addEventListener("click", () => loadNotifications(notificationPage - 1));
  account("account-notification-next").addEventListener("click", () => loadNotifications(notificationPage + 1));
  account("account-mark-read").addEventListener("click", event => {
    const session = activeAccountSession;
    if (!session) return;
    performAccountAction(event.currentTarget, async () => {
      const { error } = await accountDb.from("wishlist_notifications").update({ read_at: new Date().toISOString() })
        .eq("user_id", session.user.id).is("read_at", null);
      if (error) throw error;
      if (session !== activeAccountSession) return;
      await renderAccount(session);
      accountStatus.textContent = "Notifications marked as read.";
    });
  });

  account("account-change-password").addEventListener("click", event => {
    event.preventDefault();
    accountRecovery.hidden = false;
    account("account-new-password").focus();
  });
  accountRecovery.addEventListener("submit", event => {
    event.preventDefault();
    if (!event.submitter) return;
    performAccountAction(event.submitter, async () => {
      const { error } = await accountDb.auth.updateUser({ password: account("account-new-password").value });
      if (error) throw error;
      accountRecovery.reset();
      accountRecovery.hidden = true;
      accountMember.hidden = false;
      accountStatus.textContent = "Password updated.";
    });
  });
  account("account-signout").addEventListener("click", event => performAccountAction(event.currentTarget, async () => {
    const { error } = await accountDb.auth.signOut();
    if (error) throw error;
    accountStatus.textContent = "Signed out.";
  }));
  account("account-retry").addEventListener("click", () => renderAccount(activeAccountSession));
  account("account-settings-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!event.submitter || !activeAccountSession) return;
    performAccountAction(event.submitter, async () => {
      const photoInput = account("account-photo-url").value.trim();
      const photo = safePhoto(photoInput);
      if (photoInput && !photo) throw new Error("Enter an HTTPS profile picture URL.");
      const email = account("account-settings-email").value.trim();
      const emailChanged = email !== activeAccountSession.user.email;
      const changes = { data: {
        display_name: account("account-display-name").value.trim(),
        picture_url: photo,
        wishlist_notifications: account("account-notify").checked
      }};
      if (emailChanged) changes.email = email;
      const { error } = await accountDb.auth.updateUser(changes, { emailRedirectTo: new URL("account.html", location.href).href });
      if (error) throw error;
      accountStatus.textContent = emailChanged ? "Settings saved. Check your email to confirm the address change." : "Settings saved.";
    });
  });
  accountDb.auth.onAuthStateChange((event, session) => {
    setTimeout(async () => {
      if (!session && activeAccountSession && event === "SIGNED_OUT" && accountStatus.textContent !== "Working…") {
        accountStatus.textContent = "Your session ended. Sign in again to open your account.";
      }
      const recovery = event === "PASSWORD_RECOVERY" || (event === "INITIAL_SESSION" && recoveryRequested);
      await renderAccount(session, recovery);
      if (recovery) {
        accountRecovery.hidden = false;
        account("account-new-password").focus();
      }
    }, 0);
  });
}

const accountDb = window.supabaseClient;
const account = id => document.getElementById(id);
const accountStatus = account("account-status");
const accountLogin = account("account-login");
const accountRecovery = account("account-recovery");
const accountMember = account("account-member");
const savedRecordList = account("account-wishlist");
const accountParams = new URLSearchParams(location.search);
const requestedRecord = accountParams.get("save");
const accountRedirect = new URL("account.html", location.href);
if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestedRecord || "")) {
  accountRedirect.searchParams.set("save", requestedRecord);
}
let accountVersion = 0;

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

async function renderAccount(session) {
  const version = ++accountVersion;
  accountLogin.hidden = Boolean(session);
  accountMember.hidden = !session;
  accountRecovery.hidden = true;
  savedRecordList.replaceChildren();
  account("account-identity").textContent = session?.user.email || "";
  if (!session) return;

  try {
    const recordId = accountRedirect.searchParams.get("save");
    if (recordId) {
      const { error } = await accountDb.from("customer_wishlist")
        .upsert({ user_id: session.user.id, inventory_item_id: recordId }, { ignoreDuplicates: true });
      if (version !== accountVersion) return;
      accountRedirect.searchParams.delete("save");
      history.replaceState(null, "", accountRedirect);
      accountStatus.textContent = error ? "This record could not be saved." : "Record saved to your wishlist.";
    }
    const { data, error } = await accountDb.from("customer_wishlist")
      .select("inventory_item_id,inventory_items(title,artist)")
      .eq("user_id", session.user.id).order("created_at", { ascending: false });
    if (version !== accountVersion) return;
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) {
      const empty = document.createElement("li");
      empty.textContent = "You haven’t saved any records yet.";
      savedRecordList.append(empty);
      return;
    }
    for (const row of rows) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = `product.html?id=${encodeURIComponent(row.inventory_item_id)}`;
      link.textContent = [row.inventory_items?.title || "Record", row.inventory_items?.artist].filter(Boolean).join(" · ");
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${link.textContent} from wishlist`);
      remove.addEventListener("click", () => performAccountAction(remove, async () => {
        const { error: removalError } = await accountDb.from("customer_wishlist").delete()
          .eq("user_id", session.user.id).eq("inventory_item_id", row.inventory_item_id);
        if (removalError) throw removalError;
        await renderAccount(session);
        accountStatus.textContent = "Record removed.";
      }));
      item.append(link, " ", remove);
      savedRecordList.append(item);
    }
  } catch {
    if (version === accountVersion) accountStatus.textContent = "The wishlist could not be loaded. Please try again.";
  }
}

if (!accountDb) {
  accountLogin.hidden = true;
  accountStatus.textContent = "Record accounts are unavailable right now. Guest browsing is still available.";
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
      } else if (button.value === "register") {
        if (password.length < 8) throw new Error("Choose a password with at least eight characters.");
        const { data, error } = await accountDb.auth.signUp({
          email, password, options: { emailRedirectTo: accountRedirect.href }
        });
        if (error) throw error;
        accountLogin.reset();
        if (!data.session) accountStatus.textContent = "Check your email for the confirmation link.";
        else accountStatus.textContent = "Account created.";
      } else {
        const { error } = await accountDb.auth.signInWithPassword({ email, password });
        if (error) throw new Error("Sign-in failed. Check your email and password.");
        accountLogin.reset();
        accountStatus.textContent = "Signed in.";
      }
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
      accountStatus.textContent = "Password updated.";
    });
  });
  account("account-signout").addEventListener("click", event => performAccountAction(event.currentTarget, async () => {
    const { error } = await accountDb.auth.signOut();
    if (error) throw error;
    accountStatus.textContent = "Signed out.";
  }));
  accountDb.auth.onAuthStateChange((event, session) => {
    setTimeout(async () => {
      await renderAccount(session);
      if (event === "PASSWORD_RECOVERY") {
        accountRecovery.hidden = false;
        account("account-new-password").focus();
      }
    }, 0);
  });
}

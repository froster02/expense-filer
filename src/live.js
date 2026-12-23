// Use the database as the source of truth. Notifications only wake the importer.
export function watchAlerts(client, userId, {ready, google, refresh, offline}) {
  let timer;
  function check() {
    if (document.hidden || !ready()) return;
    if (navigator.onLine===false) return offline();
    refresh();
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(check, 800);
  }
  const channel = client.channel('alerts-'+userId)
    .on('postgres_changes', {event:'INSERT',schema:'public',table:'inbox',filter:'user_id=eq.'+userId}, schedule)
    .subscribe(state=>{ if (state==='SUBSCRIBED') schedule(); });
  window.addEventListener('online',schedule);
  window.addEventListener('offline',check);
  document.addEventListener('visibilitychange',schedule);
  // Fallback for missed notifications. Direct Gmail access has no push channel.
  const poll = setInterval(()=>{ if (!google()) check(); },60000);
  const gmail = setInterval(()=>{ if (google()) check(); },300000);
  return ()=>{
    clearTimeout(timer);
    clearInterval(poll);
    clearInterval(gmail);
    window.removeEventListener('online',schedule);
    window.removeEventListener('offline',check);
    document.removeEventListener('visibilitychange',schedule);
    client.removeChannel(channel);
  };
}

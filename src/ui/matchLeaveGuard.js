export function createMatchLeaveGuard(target) {
  let active = false;
  function confirmLeave(event) {
    event.preventDefault();
    event.returnValue = '';
  }
  return (inMatch) => {
    if (active === inMatch) return;
    active = inMatch;
    if (active) target.addEventListener('beforeunload', confirmLeave);
    else target.removeEventListener('beforeunload', confirmLeave);
  };
}

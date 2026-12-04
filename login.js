/*
 * ClassSync demo login. This localStorage flow is for classroom demonstration only.
 * A deployed system must authenticate users on a secure server.
 */
(function () {
  const ACCOUNTS_KEY = 'classsync-accounts';
  const defaults = [
    { id: '26-64158', name: 'Demo Student', password: '12345678', role: 'student', section: 'BSCS 2-A', active: true },
    { id: '2-12345', name: 'Demo Teacher', password: '12345678', role: 'teacher', section: '', active: true },
    { id: 'admin', name: 'Administrator', password: 'admin123', role: 'admin', section: '', active: true }
  ];
  let expectedAnswer = 0;
  let robotVerified = false;
  const $ = id => document.getElementById(id);

  function loadAccounts() {
    try {
      const saved = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || 'null');
      if (Array.isArray(saved) && saved.length) {
        let admin = saved.find(a => a.role === 'admin');
        if (!admin) {
          saved.push({ id: 'admin', name: 'Administrator', password: 'admin123', role: 'admin', section: '', active: true });
        } else {
          admin.id = 'admin';
          admin.password = 'admin123';
          admin.name = admin.name || 'Administrator';
          admin.active = true;
        }
        localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(saved));
        return saved;
      }
    } catch (_) {}
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(defaults));
    return defaults;
  }

  function newChallenge() {
    const a = Math.floor(Math.random() * 9) + 2;
    const b = Math.floor(Math.random() * 8) + 1;
    expectedAnswer = a + b;
    robotVerified = false;
    $('robotQuestion').textContent = 'Solve the puzzle: ' + a + ' + ' + b + ' = ?';
    $('robotAnswer').value = '';
    $('robotFeedback').textContent = '';
  }

  $('verifyRobotBtn').addEventListener('click', function () {
    if ($('robotAnswer').value.trim() !== '' && Number($('robotAnswer').value) === expectedAnswer) {
      robotVerified = true;
      $('robotFeedback').textContent = '✓ Puzzle solved. Verification complete.';
      $('robotFeedback').classList.add('success');
    } else {
      $('robotFeedback').textContent = 'Incorrect answer. Please try the new puzzle.';
      $('robotFeedback').classList.remove('success');
      newChallenge();
    }
  });

  window.showPrivacyNotice = function (event) {
    event.preventDefault();
    alert('ClassSync Privacy Notice\\n\\nYour information is used for account access and academic activities in this demo. A live school system must provide its official privacy notice and security safeguards under the Data Privacy Act of 2012 (RA 10173).');
  };

  newChallenge();

  $('loginForm').addEventListener('submit', function (event) {
    event.preventDefault();
    const selectedRole = $('accountRole').value;
    const id = $('username').value.trim();
    const password = $('password').value;
    const error = $('loginError');
    const accounts = loadAccounts();

    // Administrator credentials are recognized regardless of the visible Student/Teacher selector.
    const account = accounts.find(a => String(a.id).toLowerCase() === id.toLowerCase() &&
      a.password === password && a.role === 'admin') ||
      accounts.find(a => String(a.id).toLowerCase() === id.toLowerCase() &&
      a.password === password && a.role === selectedRole);

    if (!account || account.active === false) {
      error.textContent = account && account.active === false
        ? 'This account is inactive. Please contact the administrator.'
        : 'Incorrect ID number or password.';
      return;
    }

    if (!$('privacyConsent').checked) {
      error.textContent = 'Please read and agree to the Data Privacy Notice before logging in.';
      return;
    }

    if (!robotVerified) {
      error.textContent = 'Please solve the puzzle and complete the robot verification.';
      $('robotFeedback').textContent = 'Verification is required before logging in.';
      return;
    }

    const role = account.role;
    localStorage.setItem('classsync-current-account', JSON.stringify({ role: role, id: account.id }));
    localStorage.setItem('classsync-name-' + role + '-' + account.id, account.name || role);
    localStorage.setItem('classsync-name-' + role, account.name || role);
    error.textContent = '';
    window.location.href = 'Home.html?role=' + encodeURIComponent(role) + '&id=' + encodeURIComponent(account.id);
  });
})();

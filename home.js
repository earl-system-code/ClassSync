function setTheme(mode) {
      var isLight = (mode === 'light');
      document.body.classList.toggle('light-mode', isLight);
      localStorage.setItem('classsync-theme', mode);

      var btnDark = document.getElementById('btnDark');
      var btnLight = document.getElementById('btnLight');
      var statusText = document.getElementById('themeStatusText');

      if (btnDark && btnLight) {
        btnDark.classList.toggle('active', !isLight);
        btnLight.classList.toggle('active', isLight);
      }
      if (statusText) {
        statusText.textContent = isLight ? 'Currently using Light Mode' : 'Currently using Dark Mode';
      }
    }

    (function() {
      var savedTheme = localStorage.getItem('classsync-theme') || 'dark';
      setTheme(savedTheme);
    })();

    function toggleSidebar() {
      var sidebar = document.getElementById("sidebar");
      var btn = document.getElementById("sidebarToggleBtn");
      var isOpen = sidebar.classList.toggle("pinned");
      btn.setAttribute("aria-expanded", isOpen);
    }

    function toggleDropdown() {
      document.getElementById("dropdownMenu").classList.toggle("show");
    }

    function switchView(view, el) {
      if (view !== 'attendance') {
        stopStudentCamera();
      }
      document.querySelectorAll('.page-view').forEach(function(sec) {
        sec.classList.remove('active');
      });
      var target = document.getElementById('view-' + view);
      if (target) target.classList.add('active');

      if (el) {
        document.querySelectorAll('.nav-list > li > a').forEach(function(a) {
          a.classList.remove('active');
        });
        el.classList.add('active');
      }

      if (window.innerWidth <= 768) {
        document.getElementById("sidebar").classList.remove("pinned");
      }
    }

    /* =========================================
       GOOGLE CLASSROOM-STYLE CLASSES ENGINE
       ========================================= */
    var activeClassroomId = null;
    var currentDueFilter = 'assigned';

    // Starts empty unless this browser already has classes created by its users.
    var classroomStore = {};
    try { classroomStore = JSON.parse(localStorage.getItem('classsync-classrooms') || '{}') || {}; } catch (e) { classroomStore = {}; }
    function saveClassroomStore() {
      try {
        var latest = JSON.parse(localStorage.getItem('classsync-classrooms') || '{}') || {};
        Object.keys(classroomStore).forEach(function(cid) {
          var localClass = classroomStore[cid], latestClass = latest[cid];
          if (!latestClass) { latest[cid] = localClass; return; }
          // Merge account enrollments by account ID.
          var enrollmentMap = {};
          (latestClass.enrollments || []).concat(localClass.enrollments || []).forEach(function(entry) {
            if (entry && typeof entry === 'object' && entry.accountId) enrollmentMap[String(entry.accountId)] = entry;
          });
          localClass.enrollments = Object.keys(enrollmentMap).map(function(k) { return enrollmentMap[k]; });
          // Keep posts and activities created by any account/tab.
          ['announcements', 'activities'].forEach(function(field) {
            var byId = {};
            (latestClass[field] || []).concat(localClass[field] || []).forEach(function(item) {
              if (item && item.id) byId[String(item.id)] = item;
            });
            localClass[field] = Object.keys(byId).map(function(k) { return byId[k]; });
          });
          var studentMap = {};
          (latestClass.students || []).concat(localClass.students || []).forEach(function(st) {
            if (st && st.accountId) studentMap[String(st.accountId)] = st;
          });
          localClass.students = Object.keys(studentMap).map(function(k) { return studentMap[k]; });
          latest[cid] = localClass;
        });
        classroomStore = latest;
        localStorage.setItem('classsync-classrooms', JSON.stringify(classroomStore));
      } catch (e) {}
    }
    Object.keys(classroomStore).forEach(function(cid) {
      var cls = classroomStore[cid];
      if (!Array.isArray(cls.enrollments)) cls.enrollments = [];
      if (!Array.isArray(cls.students)) cls.students = [];
      if (!Array.isArray(cls.activities)) cls.activities = [];
      if (!Array.isArray(cls.announcements)) cls.announcements = [];
      cls.activities.forEach(function(act) {
        if (!act.submissions || typeof act.submissions !== 'object') act.submissions = {};
      });
    });

    // Enrollment is stored by account ID, never by display name or one shared boolean.
    function getStudentEnrollmentId() {
      return String(currentAccountId || '').trim();
    }
    function isStudentEnrolled(cls, accountId) {
      if (!cls) return false;
      var id = String(accountId || getStudentEnrollmentId()).trim();
      if (!id) return false;
      if (!Array.isArray(cls.enrollments)) cls.enrollments = [];
      // Migrate older demo records that only stored a shared enrolledStudent flag/name.
      return cls.enrollments.some(function(entry) {
        return typeof entry === 'object' && String(entry.accountId) === id;
      });
    }
    function enrollStudentInClass(cls, accountId, studentName) {
      if (!Array.isArray(cls.enrollments)) cls.enrollments = [];
      var id = String(accountId || '').trim();
      if (!id) return false;
      if (!cls.enrollments.some(function(entry) {
        return typeof entry === 'object' && String(entry.accountId) === id;
      })) {
        cls.enrollments.push({ accountId: id, name: studentName || 'Student', joinedAt: new Date().toISOString() });
      }
      // Keep the legacy fields for compatibility with older parts of the demo.
      cls.enrolledStudent = true;
      if (!Array.isArray(cls.students)) cls.students = [];
      if (!cls.students.some(function(st) {
        return typeof st === 'object' && String(st.accountId) === id;
      })) {
        cls.students.push({ accountId: id, name: studentName || 'Student' });
      }
      return true;
    }
    function getActivitySubmission(act, accountId) {
      var id = String(accountId || getStudentEnrollmentId());
      if (!act || !act.submissions) return null;
      return act.submissions[id] || null;
    }
    function getActivityDueDate(act) {
      if (!act || !act.due) return null;
      var d = new Date(act.due);
      if (!isNaN(d.getTime())) return d;
      // Backward compatibility with older human-readable due dates.
      var old = new Date(String(act.due));
      return isNaN(old.getTime()) ? null : old;
    }
    function formatActivityDue(act) {
      var d = getActivityDueDate(act);
      return d ? d.toLocaleString([], {year:'numeric', month:'short', day:'numeric', hour:'numeric', minute:'2-digit'}) : String(act.due || 'Not set');
    }
    function isActivityOverdue(act) {
      var due = getActivityDueDate(act);
      return !!due && Date.now() > due.getTime();
    }

    function renderAllClassCards() {
      var dashGrid = document.getElementById('dashboardClassGrid');
      var fullGrid = document.getElementById('fullClassesGrid');
      var sideList = document.getElementById('sidebarEnrolledList');
      var isTeacher = (currentRole === 'teacher');

      var cardsHtml = '';
      var sideHtml = '';

      Object.keys(classroomStore).forEach(function(id) {
        var c = classroomStore[id];
        if (c.deletedAt) return;
        if (c.status === 'pending' && currentRole !== 'admin') return;
        // Each teacher sees only classes created by their own account; admin sees all.
        if (isTeacher && currentRole !== 'admin' && c.createdById !== currentAccountId) return;
        if (!isTeacher && !isStudentEnrolled(c, currentAccountId)) return;

        var nextDue = c.activities.find(function(a) { return a.status === 'assigned' && !a.submitted; });
        var dueBlock = nextDue
          ? '<small>Due ' + nextDue.due + '</small><a href="#" onclick="event.stopPropagation(); openClassroomDetail(\'' + id + '\', \'classwork\')">' + nextDue.title + '</a>'
          : '<small>No work due soon</small><p class="empty-due">Woohoo, no work due soon!</p>';

        var subtitleHtml = isTeacher
          ? '<p>' + c.section + ' • Code: <strong>' + c.code + '</strong></p>'
          : '<p>' + c.section + ' • ' + c.room + '</p>';

        cardsHtml +=
          '<div class="class-card" style="cursor:pointer;" onclick="openClassroomDetail(\'' + id + '\')">' +
            '<div class="class-banner" style="background:' + c.banner + ';">' +
              '<h3>' + c.title + '</h3>' +
              subtitleHtml +
              '<span class="prof-name">' + c.teacher + '</span>' +
              '<img src="' + c.teacherAvatar + '" alt="Prof" class="prof-avatar">' +
            '</div>' +
            '<div class="class-body">' + dueBlock + '</div>' +
            '<div class="class-footer" onclick="event.stopPropagation()">' +
              '<button title="Open Stream" onclick="openClassroomDetail(\'' + id + '\', \'stream\')">📢</button>' +
              '<button title="Open Classwork" onclick="openClassroomDetail(\'' + id + '\', \'classwork\')">📋</button>' +
              '<button title="Chatroom" onclick="switchView(\'chatroom\', document.getElementById(\'nav-chatroom\'))">💬</button>' +
              (isTeacher && c.createdById === currentAccountId ? '<button type="button" class="outline-red-btn" title="Delete Classroom" onclick="teacherDeleteClass(\'' + id + '\')">🗑</button>' : '') +
            '</div>' +
          '</div>';
        sideHtml +=
          '<li><a href="#" onclick="openClassroomDetail(\'' + id + '\')">' +
            '<span class="dot ' + c.dotColor + '"></span>' +
            '<span class="label">' + c.title + '</span>' +
          '</a></li>';
      });

      if (dashGrid) dashGrid.innerHTML = cardsHtml;
      if (fullGrid) fullGrid.innerHTML = cardsHtml;
      if (sideList) sideList.innerHTML = sideHtml;

      syncGlobalDueViews();
    }

    function toggleClassModal(show) {
      document.getElementById('createClassPanel').classList.toggle('hidden', !show);
    }

    function toggleJoinClassModal(show) {
      document.getElementById('joinClassPanel').classList.toggle('hidden', !show);
    }

    function handleCreateNewClass(e) {
      e.preventDefault();
      var title = document.getElementById('newClassName').value.trim();
      var section = document.getElementById('newClassSection').value.trim();
      var room = document.getElementById('newClassRoom').value.trim() || 'TBA';
      var banner = document.getElementById('newClassColor').value;

      if (!title || !section) return;

      var code = Math.random().toString(36).substring(2, 8).toUpperCase();
      var id = 'cls_' + code.toLowerCase();

      classroomStore[id] = {
        id: id,
        status: 'pending',
        createdBy: (document.getElementById('topUserName').textContent || 'Teacher'),
        createdById: currentAccountId,
        createdByRole: currentRole,
        title: title,
        section: section,
        room: room,
        teacher: (document.getElementById('topUserName').textContent || 'Teacher'),
        teacherAvatar: 'https://ui-avatars.com/api/?name=Teacher&background=ffffff&color=f60000',
        banner: banner,
        dotColor: 'red',
        code: code,
        enrolledStudent: false,
        enrollments: [],
        students: [],
        announcements: [],
        activities: []
      };

      saveClassroomStore();
      e.target.reset();
      toggleClassModal(false);
      renderAdminApprovals();
      alert('Classroom request submitted. It will appear after admin approval.');
      renderAllClassCards();
    }

    function handleStudentJoinClass(e) {
      e.preventDefault();
      var codeInput = document.getElementById('studentClassCodeInput');
      var statusEl = document.getElementById('studentClassJoinStatus');
      var entered = codeInput.value.trim().toUpperCase();

      var foundId = Object.keys(classroomStore).find(function(k) {
        return classroomStore[k].code === entered;
      });

      if (!foundId) {
        statusEl.textContent = 'Invalid class code. Ask your teacher for the active code.';
        statusEl.style.color = 'var(--brand-red)';
        return;
      }

      var joiningClass = classroomStore[foundId];
      var studentName = (document.getElementById('topUserName').textContent || 'Student').trim();
      if (isStudentEnrolled(joiningClass, currentAccountId)) {
        statusEl.textContent = 'This account has already joined this classroom.';
        statusEl.style.color = 'var(--text-muted)';
        return;
      }
      enrollStudentInClass(joiningClass, currentAccountId, studentName);

      saveClassroomStore();
      codeInput.value = '';
      statusEl.textContent = '✓ Enrolled in ' + classroomStore[foundId].title + '!';
      statusEl.style.color = '#2ea043';
      renderAllClassCards();
      openClassroomDetail(foundId, 'stream');
    }

    function openClassroomDetail(classId, initialTab) {
      var cls = classroomStore[classId];
      if (!cls || cls.deletedAt || (cls.status === 'pending' && currentRole !== 'admin')) return;
      if (currentRole === 'teacher' && cls.createdById !== currentAccountId) return;
      if (currentRole === 'student' && !isStudentEnrolled(cls, currentAccountId)) return;

      activeClassroomId = classId;
      switchView('classes', document.getElementById('nav-classes'));

      document.getElementById('classesOverviewContainer').classList.add('hidden');
      document.getElementById('classroomDetailContainer').classList.remove('hidden');

      var bannerEl = document.getElementById('detailClassBanner');
      bannerEl.style.background = cls.banner;
      document.getElementById('detailClassTitle').textContent = cls.title;
      document.getElementById('detailClassSection').textContent = cls.section + ' • ' + cls.room + ' • ' + cls.teacher;
      document.getElementById('detailClassCode').textContent = cls.code;
      document.getElementById('sideClassCode').textContent = cls.code;

      renderClassroomDetailContent();
      switchClassroomTab(initialTab || 'stream');
    }

    function backToClassGrid() {
      document.getElementById('classroomDetailContainer').classList.add('hidden');
      document.getElementById('classesOverviewContainer').classList.remove('hidden');
    }

    function switchClassroomTab(tabName) {
      ['stream', 'classwork', 'people'].forEach(function(t) {
        document.getElementById('tabBtn-' + t).classList.toggle('active', t === tabName);
        document.getElementById('classTab-' + t).classList.toggle('hidden', t !== tabName);
      });
    }

    function toggleActivityCreator() {
      document.getElementById('activityCreatorPanel').classList.toggle('hidden');
    }

    function postClassAnnouncement(e) {
      e.preventDefault();
      var cls = classroomStore[activeClassroomId];
      if (!cls) return;

      var textEl = document.getElementById('announcementTextInput');
      var attachEl = document.getElementById('announcementAttachInput');
      var text = textEl.value.trim();
      if (!text) return;

      cls.announcements.unshift({
        id: 'ann_' + Date.now(),
        author: (document.getElementById('topUserName').textContent || 'Teacher'),
        avatar: 'https://ui-avatars.com/api/?name=Maria+Santos&background=f60000&color=ffffff',
        time: 'Just now',
        text: text,
        attachment: attachEl.value.trim(),
        comments: []
      });

      saveClassroomStore();
      textEl.value = '';
      attachEl.value = '';
      renderClassroomDetailContent();
    }

    function addStreamComment(e, annId) {
      e.preventDefault();
      var cls = classroomStore[activeClassroomId];
      var ann = cls.announcements.find(function(a) { return a.id === annId; });
      var input = document.getElementById('commentInput_' + annId);
      if (!ann || !input || !input.value.trim()) return;

      ann.comments.push({
        author: (document.getElementById('topUserName').textContent || (currentRole === 'teacher' ? 'Teacher' : 'Student')),
        text: input.value.trim()
      });

      input.value = '';
      saveClassroomStore();
      renderClassroomDetailContent();
    }

    function postClassActivity(e) {
      e.preventDefault();
      var cls = classroomStore[activeClassroomId];
      if (!cls || currentRole !== 'teacher' || cls.createdById !== currentAccountId) return;

      var type = document.getElementById('actType').value;
      var title = document.getElementById('actTitle').value.trim();
      var instructions = document.getElementById('actInstructions').value.trim();
      var points = document.getElementById('actPoints').value || 100;
      var dueInput = document.getElementById('actDueDate').value;
      var dueDate = dueInput ? new Date(dueInput) : null;

      if (!title || !dueDate || isNaN(dueDate.getTime())) {
        alert('Please enter a valid due date and time.');
        return;
      }
      if (dueDate.getTime() <= Date.now()) {
        alert('Due date and time must be in the future.');
        return;
      }

      var actId = 'act_' + Date.now();
      cls.activities.unshift({
        id: actId,
        type: type,
        title: title,
        instructions: instructions,
        points: points,
        due: dueDate.toISOString(),
        status: 'assigned',
        submitted: false,
        submissionNote: '',
        submissions: {}
      });

      // This stream post acts as an in-app announcement for every enrolled student.
      cls.announcements.unshift({
        id: 'ann_act_' + Date.now(),
        author: (document.getElementById('topUserName').textContent || 'Teacher'),
        avatar: 'https://ui-avatars.com/api/?name=Teacher&background=f60000&color=ffffff',
        time: 'Just now',
        text: '📋 New ' + type.toLowerCase() + ': ' + title + '. Due: ' + formatActivityDue({due: dueDate.toISOString()}),
        attachment: '',
        comments: []
      });

      saveClassroomStore();
      e.target.reset();
      toggleActivityCreator();
      renderAllClassCards();
      renderClassroomDetailContent();
      alert('Activity posted. Enrolled students will see it in their Classwork and class announcements.');
    }

    function studentTurnInActivity(actId) {
      var cls = classroomStore[activeClassroomId];
      if (!cls || currentRole !== 'student' || !isStudentEnrolled(cls, currentAccountId)) return;
      var act = cls.activities.find(function(a) { return a.id === actId; });
      if (!act) return;

      var noteInput = document.getElementById('subNote_' + actId);
      var noteVal = (noteInput && noteInput.value.trim()) ? noteInput.value.trim() : 'Work_Submission.pdf';
      if (isActivityOverdue(act)) {
        alert('The due date has passed. This activity is now marked as overdue.');
        renderClassroomDetailContent();
        return;
      }

      if (!act.submissions || typeof act.submissions !== 'object') act.submissions = {};
      var studentId = String(currentAccountId || '');
      if (!studentId) return;
      act.submissions[studentId] = {
        accountId: studentId,
        studentName: (document.getElementById('topUserName').textContent || 'Student').trim(),
        note: noteVal,
        submittedAt: new Date().toISOString(),
        late: false
      };
      act.submitted = true; // Legacy compatibility only; each student uses their own submission record.
      act.status = 'done';
      act.submissionNote = 'Submission received';
      saveClassroomStore();
      renderAllClassCards();
      renderClassroomDetailContent();
    }

    function viewActivitySubmissions(actId) {
      var cls = classroomStore[activeClassroomId];
      var act = cls && cls.activities.find(function(a) { return a.id === actId; });
      if (!cls || !act || currentRole !== 'teacher' || cls.createdById !== currentAccountId) return;

      var enrolled = Array.isArray(cls.enrollments) ? cls.enrollments : [];
      var submissions = act.submissions || {};
      var rows = enrolled.map(function(entry) {
        if (!entry || typeof entry !== 'object') return '';
        var submission = submissions[String(entry.accountId)] || null;
        return '<div class="submission-row">' +
          '<div><strong>' + escapeClassText(entry.name || 'Student') + '</strong><small>ID: ' + escapeClassText(entry.accountId || '—') + '</small></div>' +
          '<span class="submission-state ' + (submission ? 'is-submitted' : 'is-pending') + '">' +
          (submission ? 'Submitted' : (isActivityOverdue(act) ? 'Missing' : 'Not submitted')) + '</span>' +
          (submission ? '<small class="submission-note">' + escapeClassText(submission.note || '') + '<br>' + new Date(submission.submittedAt).toLocaleString() + '</small>' : '') +
        '</div>';
      }).join('');

      var modal = document.getElementById('classSubmissionModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'classSubmissionModal';
        modal.className = 'class-submission-modal';
        document.body.appendChild(modal);
      }
      modal.innerHTML = '<div class="class-submission-dialog" role="dialog" aria-modal="true" aria-label="Activity submissions">' +
        '<div class="submission-modal-head"><div><h3>' + escapeClassText(act.title) + '</h3><small>Student submission status</small></div>' +
        '<button type="button" class="dots-btn" onclick="closeActivitySubmissions()" aria-label="Close">✕</button></div>' +
        (rows || '<p class="perf-empty">No students have joined this classroom yet.</p>') +
        '<button type="button" class="red-btn submission-close-btn" onclick="closeActivitySubmissions()">Close</button>' +
        '</div>';
      modal.classList.add('is-open');
    }
    function closeActivitySubmissions() {
      var modal = document.getElementById('classSubmissionModal');
      if (modal) modal.classList.remove('is-open');
    }
    function escapeClassText(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function(ch) {
        return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch];
      });
    }

    function renderClassroomDetailContent() {
      var cls = classroomStore[activeClassroomId];
      if (!cls) return;

      var isTeacher = (currentRole === 'teacher');
      document.getElementById('teacherAnnouncementBox').classList.toggle('hidden', !isTeacher);
      document.getElementById('teacherClassworkControls').classList.toggle('hidden', !isTeacher);
      document.getElementById('detailCodePill').classList.toggle('hidden', !isTeacher);
      document.getElementById('sideCodeCard').classList.toggle('hidden', !isTeacher);

      // Upcoming sidebar box
      var upcomingBox = document.getElementById('detailUpcomingBox');
      var upcomingActs = cls.activities.filter(function(a) { return a.status === 'assigned' && !a.submitted; });
      if (upcomingActs.length === 0) {
        upcomingBox.innerHTML = 'Woohoo, no work due soon!';
      } else {
        upcomingBox.innerHTML = upcomingActs.map(function(a) {
          return '<div style="margin-bottom:8px;"><strong style="color:var(--text-main); display:block;">' + a.title + '</strong><small>Due ' + a.due + '</small></div>';
        }).join('');
      }

      // Stream feed
      var streamEl = document.getElementById('classStreamFeed');
      if (cls.announcements.length === 0) {
        streamEl.innerHTML = '<div class="floating-panel"><p style="color:var(--text-muted); font-size:13px;">No announcements yet in this class stream.</p></div>';
      } else {
        streamEl.innerHTML = cls.announcements.map(function(ann) {
          var attachHtml = ann.attachment
            ? '<div class="msgr-shared-file" style="margin-top:10px; display:inline-block;">📎 ' + ann.attachment + '</div>'
            : '';

          var commentsHtml = ann.comments.map(function(c) {
            return '<div class="gclass-comment-item"><strong>' + c.author + ':</strong> ' + c.text + '</div>';
          }).join('');

          return (
            '<div class="floating-panel">' +
              '<div style="display:flex; align-items:center; gap:10px; margin-bottom:10px;">' +
                '<img src="' + ann.avatar + '" style="width:38px; height:38px; border-radius:50%;" alt="Author">' +
                '<div>' +
                  '<strong style="font-size:14px; display:block;">' + ann.author + '</strong>' +
                  '<small style="font-size:11px; color:var(--text-muted);">' + ann.time + '</small>' +
                '</div>' +
              '</div>' +
              '<p style="font-size:14px; line-height:1.5;">' + ann.text + '</p>' +
              attachHtml +
              '<div class="gclass-comments-box">' +
                commentsHtml +
                '<form onsubmit="addStreamComment(event, \'' + ann.id + '\')" style="display:flex; gap:8px; margin-top:8px;">' +
                  '<input type="text" id="commentInput_' + ann.id + '" class="qr-select" style="padding:7px 12px; font-size:12px;" placeholder="Add class comment...">' +
                  '<button type="submit" class="dots-btn" style="width:auto; padding:0 12px; font-size:12px;">Send</button>' +
                '</form>' +
              '</div>' +
            '</div>'
          );
        }).join('');
      }

      // Classwork list
      var cwEl = document.getElementById('classworkListContainer');
      if (cls.activities.length === 0) {
        cwEl.innerHTML = '<div class="floating-panel"><p style="color:var(--text-muted); font-size:13px;">No activities or assignments posted yet.</p></div>';
      } else {
        cwEl.innerHTML = cls.activities.map(function(act) {
          var mySubmission = getActivitySubmission(act, currentAccountId);
          var overdue = isActivityOverdue(act);
          var badgeHtml = isTeacher
            ? '<span class="status-pill late">' + Object.keys(act.submissions || {}).length + ' submitted</span>'
            : (mySubmission
              ? '<span class="status-pill present">Turned In</span>'
              : (overdue ? '<span class="status-pill absent">Missing</span>' : '<span class="status-pill late">Assigned • ' + act.points + ' pts</span>'));

          var actionArea = '';
          if (isTeacher) {
            actionArea = '<div class="teacher-activity-actions"><span>Due: ' + formatActivityDue(act) + '</span>' +
              '<button type="button" class="red-btn view-submissions-btn" onclick="viewActivitySubmissions(\'' + act.id + '\')">View Submissions (' + Object.keys(act.submissions || {}).length + ')</button></div>';
          } else {
            if (mySubmission) {
              actionArea = '<div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border-color); font-size:12px; color:#2ea043; font-weight:600;">✓ Turned in: ' + escapeClassText(mySubmission.note) + '</div>';
            } else if (overdue) {
              actionArea = '<div class="overdue-notice">Due date has passed. This activity is marked as missing.</div>';
            } else {
              actionArea =
                '<div style="margin-top:12px; padding-top:10px; border-top:1px solid var(--border-color); display:flex; gap:8px; flex-wrap:wrap; align-items:center;">' +
                  '<input type="text" id="subNote_' + act.id + '" class="qr-select" style="max-width:280px; padding:7px 10px; font-size:12px;" placeholder="Attach filename or link (e.g. Lab4.zip)">' +
                  '<button type="button" class="red-btn" style="padding:7px 14px; font-size:12px;" onclick="studentTurnInActivity(\'' + act.id + '\')">Turn In Work</button>' +
                '</div>';
            }
          }

          return (
            '<div class="floating-panel">' +
              '<div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">' +
                '<div>' +
                  '<span class="msgr-role-pill">' + act.type + '</span>' +
                  '<strong style="font-size:16px;">' + act.title + '</strong>' +
                  '<div style="font-size:12px; color:var(--text-muted); margin-top:4px;">Due: <strong>' + act.due + '</strong></div>' +
                '</div>' +
                badgeHtml +
              '</div>' +
              '<p style="font-size:13px; color:var(--text-muted); margin-top:10px; line-height:1.45;">' + act.instructions + '</p>' +
              actionArea +
            '</div>'
          );
        }).join('');
      }

      // People tab
      document.getElementById('classPeopleTeachers').innerHTML =
        '<div style="display:flex; align-items:center; gap:12px; padding:8px 0;">' +
          '<img src="' + cls.teacherAvatar + '" style="width:36px; height:36px; border-radius:50%; border:1px solid var(--border-color);" alt="Teacher">' +
          '<strong>' + cls.teacher + '</strong>' +
        '</div>';

      var enrolledStudents = Array.isArray(cls.enrollments) ? cls.enrollments : [];
      document.getElementById('classPeopleStudents').innerHTML = enrolledStudents.length ? enrolledStudents.map(function(st) {
        var studentName = st && typeof st === 'object' ? (st.name || 'Student') : String(st);
        var studentId = st && typeof st === 'object' ? (st.accountId || '') : '';
        return (
          '<div style="display:flex; align-items:center; gap:12px; padding:10px 0; border-bottom:1px solid var(--border-color);">' +
            '<img src="https://ui-avatars.com/api/?name=' + encodeURIComponent(studentName) + '&background=333333&color=ffffff" style="width:34px; height:34px; border-radius:50%;" alt="Student avatar">' +
            '<span style="font-size:14px;">' + escapeClassText(studentName) + (studentId ? '<small style="display:block;color:var(--text-muted);">' + escapeClassText(studentId) + '</small>' : '') + '</span>' +
          '</div>'
        );
      }).join('') : '<p style="color:var(--text-muted);font-size:13px;">No students have joined this class yet.</p>';
    }

    function syncGlobalDueViews() {
      var assigned = [];
      var missing = [];
      var done = [];

      Object.keys(classroomStore).forEach(function(cid) {
        var cls = classroomStore[cid];
        if (currentRole === 'student' && !isStudentEnrolled(cls, currentAccountId)) return;

        cls.activities.forEach(function(act) {
          var mySubmission = currentRole === 'student' ? getActivitySubmission(act, currentAccountId) : null;
          var item = { classId: cid, classTitle: cls.title, dotColor: cls.dotColor, act: act };
          if (currentRole === 'student' && mySubmission) {
            done.push(item);
          } else if (currentRole === 'student' && isActivityOverdue(act)) {
            missing.push(item);
          } else if (currentRole === 'teacher' && Object.keys(act.submissions || {}).length > 0) {
            done.push(item);
          } else {
            assigned.push(item);
          }
        });
      });

      var sideBadge = document.getElementById('sidebarDueBadge');
      if (sideBadge) sideBadge.textContent = assigned.length;

      var dashBtn = document.getElementById('dashDueBtn');
      if (dashBtn) dashBtn.textContent = 'View Due (' + assigned.length + ')';

      var dashText = document.getElementById('dashDueCountText');
      if (dashText) dashText.textContent = assigned.length + ' pending task' + (assigned.length === 1 ? '' : 's');

      var dashDueList = document.getElementById('dashboardDueSoonList');
      if (dashDueList) {
        dashDueList.innerHTML = assigned.slice(0, 4).map(function(item) {
          return (
            '<div class="mini-due-item" onclick="openClassroomDetail(\'' + item.classId + '\', \'classwork\')">' +
              '<span class="dot ' + item.dotColor + '"></span>' +
              '<div class="mini-due-info">' +
                '<strong>' + item.act.title + '</strong>' +
                '<small>' + item.classTitle.split('—')[0].trim() + ' • <span class="urgent-text">' + item.act.due + '</span></small>' +
              '</div>' +
            '</div>'
          );
        }).join('') || '<p style="font-size:13px; color:var(--text-muted);">No pending tasks yet.</p>';
      }

      document.getElementById('dueTabAssigned').textContent = 'Assigned (' + assigned.length + ')';
      document.getElementById('dueTabMissing').textContent = 'Missing (' + missing.length + ')';
      document.getElementById('dueTabDone').textContent = 'Done (' + done.length + ')';

      var listEl = document.getElementById('dueTaskList');
      if (!listEl) return;

      var allGroups = [
        { group: 'assigned', items: assigned, badgeClass: 'urgent', icon: '📋', bg: '#f60000' },
        { group: 'missing', items: missing, badgeClass: 'urgent', icon: '⚠️', bg: '#b00020' },
        { group: 'done', items: done, badgeClass: 'done', icon: '✓', bg: '#5f6368' }
      ];

      var html = '';
      allGroups.forEach(function(g) {
        g.items.forEach(function(item) {
          var hiddenCls = (g.group !== currentDueFilter) ? ' hidden' : '';
          var dueText = (g.group === 'done') ? 'Turned in' : (g.group === 'missing' ? 'Missing' : 'Due ' + formatActivityDue(item.act));
          html +=
            '<div class="task-row' + hiddenCls + '" data-group="' + g.group + '" style="cursor:pointer;" onclick="openClassroomDetail(\'' + item.classId + '\', \'classwork\')">' +
              '<div class="task-icon" style="background:' + g.bg + ';">' + g.icon + '</div>' +
              '<div class="task-info">' +
                '<h4>' + item.act.title + '</h4>' +
                '<p>' + item.classTitle + (item.act.submissionNote ? ' • ' + item.act.submissionNote : '') + '</p>' +
              '</div>' +
              '<span class="task-deadline ' + g.badgeClass + '">' + dueText + '</span>' +
            '</div>';
        });
      });

      listEl.innerHTML = html;
    }

    function filterTasks(group, btn) {
      currentDueFilter = group;
      document.querySelectorAll('.due-tab').forEach(function(b) {
        b.classList.remove('active');
      });
      btn.classList.add('active');

      document.querySelectorAll('.task-row').forEach(function(row) {
        row.classList.toggle('hidden', row.getAttribute('data-group') !== group);
      });
    }

    /* =========================================
       SCHOOL-ONLY MESSENGER (MANUAL GC NAME + AUTO CODE)
       ========================================= */
    var currentThreadId = null;
    var chatBubbleColor = '#f60000';

    // No sample group chats or messages. Threads are created by users.
    var classJoinCodes = {};
    var schoolThreads = {};
    try { schoolThreads = JSON.parse(localStorage.getItem('classsync-chats') || '{}') || {}; } catch (e) { schoolThreads = {}; }
    Object.keys(schoolThreads).forEach(function(id) {
      if (schoolThreads[id].code) classJoinCodes[schoolThreads[id].code] = id;
      if (!Array.isArray(schoolThreads[id].messages)) schoolThreads[id].messages = [];
      if (!Array.isArray(schoolThreads[id].memberAccountIds)) schoolThreads[id].memberAccountIds = [];
    });
    function saveSchoolThreads() {
      try {
        var latest = JSON.parse(localStorage.getItem('classsync-chats') || '{}') || {};
        Object.keys(schoolThreads).forEach(function(id) {
          var localThread = schoolThreads[id], latestThread = latest[id];
          if (!latestThread) { latest[id] = localThread; return; }
          var members = Array.from(new Set((latestThread.memberAccountIds || []).concat(localThread.memberAccountIds || []).map(String)));
          localThread.memberAccountIds = members;
          var messagesById = {};
          (latestThread.messages || []).concat(localThread.messages || []).forEach(function(message, index) {
            var key = message.id || [message.senderAccountId || message.sender, message.time, message.text].join('|');
            messagesById[String(key)] = message;
          });
          localThread.messages = Object.keys(messagesById).map(function(k) { return messagesById[k]; });
          // Do not roll back an approval made by the administrator in another tab.
          if (latestThread.status === 'approved') localThread.status = 'approved';
          latest[id] = localThread;
        });
        schoolThreads = latest;
        classJoinCodes = {};
        Object.keys(schoolThreads).forEach(function(id) {
          if (schoolThreads[id].code && !schoolThreads[id].deletedAt) classJoinCodes[schoolThreads[id].code] = id;
        });
        localStorage.setItem('classsync-chats', JSON.stringify(schoolThreads));
      } catch (e) {}
    }

    window.addEventListener('storage', function(event) {
      if (event.key === 'classsync-chats' && event.newValue) {
        try {
          schoolThreads = JSON.parse(event.newValue) || {};
          classJoinCodes = {};
          Object.keys(schoolThreads).forEach(function(id) {
            var thread = schoolThreads[id];
            if (thread.code && !thread.deletedAt) classJoinCodes[thread.code] = id;
            if (!Array.isArray(thread.messages)) thread.messages = [];
            if (!Array.isArray(thread.memberAccountIds)) thread.memberAccountIds = [];
          });
          renderMessengerSidebar();
          if (currentThreadId && schoolThreads[currentThreadId]) renderMessengerMessages();
        } catch (e) {}
      }
      if (event.key === 'classsync-classrooms' && event.newValue) {
        try {
          classroomStore = JSON.parse(event.newValue) || {};
          renderAllClassCards();
          renderClassroomDetailContent();
          if (activeClassroomId && classroomStore[activeClassroomId]) {
            renderClassroomDetailContent();
          }
        } catch (e) {}
      }
    });

    function createClassChatCode() {
      var gcInput = document.getElementById('chatCreateGcName');
      var gcName = gcInput.value.trim();
      if (!gcName) { gcInput.focus(); alert('Please enter a name for the Group Chat (GC) first.'); return; }
      var code = Math.random().toString(36).substring(2, 8).toUpperCase();
      var threadId = 'gc_' + code.toLowerCase();
      schoolThreads[threadId] = {
        type: 'class', code: code, memberAccountIds: [], name: gcName,
        status: 'pending', createdBy: (document.getElementById('topUserName').textContent || 'Teacher'), createdById: currentAccountId, createdByRole: currentRole,
        avatar: 'https://ui-avatars.com/api/?name=' + encodeURIComponent(gcName) + '&background=f60000&color=fff',
        preview: 'Awaiting admin approval', time: 'Just now', unread: false, messages: []
      };
      saveSchoolThreads(); gcInput.value = '';
      document.getElementById('generatedChatCodeBanner').classList.add('hidden');
      document.getElementById('chatNameCount').textContent = '0 / 45';
      renderAdminApprovals(); renderMessengerSidebar();
      alert('Chatroom request submitted. The join code will be available after admin approval.');
    }

    function copyChatCode() {
      var code = document.getElementById('displayChatJoinCode').textContent;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(code);
      }
      alert('GC Join Code copied: ' + code);
    }

    function studentJoinWithCode() {
      var input = document.getElementById('studentJoinCodeInput');
      var feedback = document.getElementById('studentJoinFeedback');
      var entered = input.value.trim().toUpperCase();

      if (!entered) {
        feedback.textContent = "Please enter a GC code from your teacher.";
        feedback.style.color = "var(--brand-red)";
        return;
      }

      var targetId = classJoinCodes[entered];
      if (!targetId || !schoolThreads[targetId] || schoolThreads[targetId].status === 'pending' || schoolThreads[targetId].deletedAt) {
        feedback.textContent = "Invalid or not-yet-approved code. Ask your teacher for the active GC code.";
        feedback.style.color = "var(--brand-red)";
        return;
      }

      // Membership belongs to the signed-in student account, not to the browser
      // or to one shared boolean on the chatroom.
      var accountId = String(currentAccountId || '').trim();
      if (!accountId) {
        feedback.textContent = 'Please log in with your student account first.';
        feedback.style.color = 'var(--brand-red)';
        return;
      }
      var targetThread = schoolThreads[targetId];
      if (!Array.isArray(targetThread.memberAccountIds)) {
        targetThread.memberAccountIds = [];
      }
      if (!targetThread.memberAccountIds.some(function(id) {
        return String(id) === accountId;
      })) {
        targetThread.memberAccountIds.push(accountId);
      }
      saveSchoolThreads();
      feedback.textContent = "✓ Joined " + schoolThreads[targetId].name + "!";
      feedback.style.color = "#2ea043";
      input.value = '';

      openMessengerThread(targetId);
    }

    function isThreadVisibleForRole(thread) {
      if (!thread || thread.deletedAt || thread.status === 'pending') return currentRole === 'admin';
      if (currentRole === 'admin') return true;
      if (currentRole === 'teacher') return thread.createdById === currentAccountId || thread.teacherAccountId === currentAccountId;
      if (thread.type === 'class') {
        // Only the account that joined this chatroom can see it.
        var memberIds = Array.isArray(thread.memberAccountIds) ? thread.memberAccountIds : [];
        return !!currentAccountId && memberIds.some(function(id) {
          return String(id) === String(currentAccountId);
        });
      }
      if (thread.type === 'pm_teacher') return true;
      return false;
    }

    function getThreadDisplayMeta(thread) {
      if (thread.type === 'class') {
        return {
          title: thread.name,
          sub: (currentRole === 'teacher') ? thread.status : "Official Academic Group Chat",
          avatar: thread.avatar
        };
      }
      if (currentRole === 'teacher') {
        return {
          title: thread.studentName + " (Student)",
          sub: "Direct Student Inquiry • BSCS 2-A",
          avatar: thread.avatarStudent
        };
      } else {
        return {
          title: thread.teacherName + " (Teacher)",
          sub: "Direct Faculty PM • School Purposes Only",
          avatar: thread.avatarTeacher
        };
      }
    }

    function renderMessengerSidebar(filterText) {
      // Re-read shared storage so an approval made by the administrator is reflected here.
      try {
        var latestThreads = JSON.parse(localStorage.getItem('classsync-chats') || 'null');
        if (latestThreads && typeof latestThreads === 'object') {
          schoolThreads = latestThreads;
          classJoinCodes = {};
          Object.keys(schoolThreads).forEach(function(id) {
            if (schoolThreads[id].code && !schoolThreads[id].deletedAt) classJoinCodes[schoolThreads[id].code] = id;
          });
        }
      } catch (e) {}
      var listEl = document.getElementById('msgrThreadList');
      var stripEl = document.getElementById('msgrAllowedStrip');
      if (!listEl) return;

      var query = (filterText || '').toLowerCase();
      var listHtml = '';
      var stripHtml = '';
      var unreadTotal = 0;

      Object.keys(schoolThreads).forEach(function(id) {
        var t = schoolThreads[id];
        if (!isThreadVisibleForRole(t)) return;

        var meta = getThreadDisplayMeta(t);
        if (t.unread) unreadTotal++;

        stripHtml +=
          '<div class="msgr-active-user" onclick="openMessengerThread(\'' + id + '\')" title="' + meta.title + '">' +
            '<div class="msgr-avatar-wrap">' +
              '<img src="' + meta.avatar + '" alt="' + meta.title + '">' +
              '<span class="msgr-online-dot"></span>' +
            '</div>' +
            '<span>' + meta.title.split(' ')[0] + ' ' + (meta.title.split(' ')[1] || '') + '</span>' +
          '</div>';

        if (query && meta.title.toLowerCase().indexOf(query) === -1 && t.preview.toLowerCase().indexOf(query) === -1) {
          return;
        }

        var activeClass = (id === currentThreadId) ? ' active' : '';
        var unreadClass = t.unread ? ' unread' : '';
        var tagLabel = (t.type === 'class') ? 'GC' : (currentRole === 'student' ? 'Teacher' : 'Student');

        listHtml +=
          '<div class="msgr-thread-item' + activeClass + unreadClass + '" onclick="openMessengerThread(\'' + id + '\')">' +
            '<div class="msgr-avatar-wrap">' +
              '<img src="' + meta.avatar + '" alt="' + meta.title + '">' +
              '<span class="msgr-online-dot"></span>' +
            '</div>' +
            '<div class="msgr-thread-info">' +
              '<div class="msgr-thread-top">' +
                '<strong>' + meta.title + '</strong>' +
                '<span>' + t.time + '</span>' +
              '</div>' +
              '<p><span class="msgr-role-pill">' + tagLabel + '</span> ' + t.preview + '</p>' +
            '</div>' +
            (t.unread ? '<span class="msgr-unread-dot"></span>' : '') +
          '</div>';
      });

      if (!stripHtml) stripHtml = '<div class="perf-empty">No active conversations.</div>';
      if (stripEl) stripEl.innerHTML = stripHtml;
      listEl.innerHTML = listHtml || '<div class="perf-empty">No conversations yet. Create a group chat or join using a code.</div>';

      var badge = document.getElementById('sidebarChatBadge');
      if (badge) {
        badge.textContent = unreadTotal;
        badge.style.display = unreadTotal > 0 ? 'inline-block' : 'none';
      }
    }

    function openMessengerThread(threadId) {
      var thread = schoolThreads[threadId];
      if (!thread || !isThreadVisibleForRole(thread)) return;

      currentThreadId = threadId;
      thread.unread = false;

      var meta = getThreadDisplayMeta(thread);
      document.getElementById('msgrActiveName').textContent = meta.title;
      document.getElementById('msgrActiveStatus').textContent = meta.sub;
      document.getElementById('msgrActiveAvatar').src = meta.avatar;

      document.getElementById('msgrInfoName').textContent = meta.title;
      document.getElementById('msgrInfoSub').textContent = meta.sub;
      document.getElementById('msgrInfoAvatar').src = meta.avatar;
      var infoCodeWrap = document.getElementById('msgrInfoCodeWrap');
      var infoCode = document.getElementById('msgrInfoCode');
      if (infoCodeWrap && infoCode) {
        infoCodeWrap.classList.toggle('hidden', !(thread.type === 'class' && thread.code && thread.status === 'approved'));
        infoCode.textContent = thread.code || '------';
      }
      var deleteChatBtn = document.getElementById('teacherDeleteChatBtn');
      if (deleteChatBtn) deleteChatBtn.classList.toggle('hidden', !(currentRole === 'teacher' && thread.createdById === currentAccountId));

      document.getElementById('messengerShell').classList.add('mobile-chat-open');

      renderMessengerSidebar(document.getElementById('msgrSearchInput').value);
      renderMessengerMessages();
    }

    function closeMobileThread() {
      document.getElementById('messengerShell').classList.remove('mobile-chat-open');
    }

    function renderMessengerMessages() {
      var feed = document.getElementById('msgrMessagesFeed');
      var thread = schoolThreads[currentThreadId];
      if (!feed || !thread) return;

      var html = '<div class="msgr-date-divider"><span>Academic Conversation • Logged for School Purposes</span></div>';

      thread.messages.forEach(function(m, idx) {
        var isMe = !!m.senderAccountId && String(m.senderAccountId) === String(currentAccountId || '');

        if (isMe) {
          html +=
            '<div class="msgr-msg-row me">' +
              '<div class="msgr-bubble-group">' +
                '<div class="msgr-bubble me-bubble" style="background:' + chatBubbleColor + ';">' +
                  m.text +
                '</div>' +
              '</div>' +
              (idx === thread.messages.length - 1 ? '<span class="msgr-seen-tag">Sent • ' + m.time + '</span>' : '') +
            '</div>';
        } else {
          html +=
            '<div class="msgr-msg-row other">' +
              '<img class="msgr-msg-avatar" src="' + m.avatar + '" alt="' + m.sender + '">' +
              '<div class="msgr-other-col">' +
                '<small class="msgr-sender-label">' + m.sender + ' • ' + m.time + '</small>' +
                '<div class="msgr-bubble-group">' +
                  '<div class="msgr-bubble other-bubble">' + m.text + '</div>' +
                '</div>' +
              '</div>' +
            '</div>';
        }
      });

      feed.innerHTML = html;
      feed.scrollTop = feed.scrollHeight;
    }

    document.getElementById('msgrInput').addEventListener('input', function() {
      var btn = document.getElementById('msgrQuickActionBtn');
      if (this.value.trim().length > 0) {
        btn.textContent = '➤';
        btn.title = 'Send Message';
      } else {
        btn.textContent = '👍';
        btn.title = 'Send Thumbs Up';
      }
    });

    function handleComposerAction() {
      var input = document.getElementById('msgrInput');
      if (input.value.trim().length > 0) {
        sendMessengerMsg(new Event('submit'));
      } else {
        pushMessageToThread('👍');
      }
    }

    function sendMessengerMsg(e) {
      e.preventDefault();
      var input = document.getElementById('msgrInput');
      var text = input.value.trim();
      if (!text) return;

      pushMessageToThread(text);
      input.value = '';
      var btn = document.getElementById('msgrQuickActionBtn');
      btn.textContent = '👍';
    }

    function pushMessageToThread(text) {
      var now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      var thread = schoolThreads[currentThreadId];
      if (!thread) { alert('Select a conversation or create/join a group chat first.'); return; }
      var isTeacher = (currentRole === 'teacher');
      var displayName = (document.getElementById('topUserName').textContent || (isTeacher ? 'Teacher' : 'Student')).trim();

      thread.messages.push({
        id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        sender: displayName + (isTeacher ? " (Teacher)" : " (Student)"),
        avatar: "https://ui-avatars.com/api/?name=" + encodeURIComponent(displayName) + "&background=333333&color=fff",
        text: text,
        time: now,
        senderRole: currentRole,
        senderAccountId: String(currentAccountId || '')
      });

      thread.preview = displayName + ": " + text;
      thread.time = "Just now";
      saveSchoolThreads();
      renderMessengerSidebar(document.getElementById('msgrSearchInput').value);
      renderMessengerMessages();
    }

    function insertEmoji(emoji) {
      var input = document.getElementById('msgrInput');
      input.value += emoji;
      input.focus();
      input.dispatchEvent(new Event('input'));
    }

    function sendQuickAttachment() {
      var input = document.getElementById('msgrInput');
      if (input) { input.focus(); input.placeholder = 'Type the name or link of your academic file...'; }
    }

    function filterMessengerThreads(val) {
      renderMessengerSidebar(val);
    }

    function toggleMsgrInfo() {
      document.getElementById('msgrInfoPane').classList.toggle('hidden');
    }
    function copyInfoChatCode() {
      var code = document.getElementById('msgrInfoCode').textContent;
      if (!code || code === '------') return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(function(){ alert('GC code copied: ' + code); }).catch(function(){ alert('GC code: ' + code); });
      } else {
        alert('GC code: ' + code);
      }
    }

    /* =========================================
       PER-SUBJECT PERFORMANCE TRACKER
       ========================================= */
    var subjectPerformanceData = {};

    /* TEACHER PERFORMANCE RECORDS: raw scores entered by the teacher */
    var teacherPerformanceRecords = [];
    function getPerformanceStorageKey() { return 'classSyncPerformanceRecords'; }
    try {
      teacherPerformanceRecords = JSON.parse(localStorage.getItem(getPerformanceStorageKey()) || '[]');
      if (!Array.isArray(teacherPerformanceRecords)) teacherPerformanceRecords = [];
    } catch (e) { teacherPerformanceRecords = []; }

    var editingPerformanceIndex = -1;
    var perfScoreFields = [
      ['activityCount','perfActivityCount'], ['activityTotal','perfActivityTotal'],
      ['activityScore','perfActivityScore'], ['activityMax','perfActivityMax'],
      ['performanceScore','perfPerformanceScore'], ['performanceMax','perfPerformanceMax'],
      ['quizScore','perfQuizScore'], ['quizMax','perfQuizMax'],
      ['prelimScore','perfPrelimScore'], ['prelimMax','perfPrelimMax'],
      ['midtermScore','perfMidtermScore'], ['midtermMax','perfMidtermMax'],
      ['finalScore','perfFinalScore'], ['finalMax','perfFinalMax'],
      ['projectScore','perfProjectScore'], ['projectMax','perfProjectMax'],
      ['attendanceCount','perfAttendanceCount'], ['attendanceTotal','perfAttendanceTotal']
    ];

    function escapePerfText(value) {
      return String(value == null ? '' : value).replace(/[&<>"']/g, function(ch) {
        return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]);
      });
    }
    function perfPercent(score, max) {
      max = Number(max);
      return max > 0 ? Math.max(0, Math.min(100, Number(score) / max * 100)) : 0;
    }
    function calculatePerformanceAverage(record) {
      var pairs = [
        ['activityScore','activityMax'], ['performanceScore','performanceMax'],
        ['quizScore','quizMax'], ['prelimScore','prelimMax'],
        ['midtermScore','midtermMax'], ['finalScore','finalMax'],
        ['projectScore','projectMax']
      ];
      var values = pairs.map(function(p) { return perfPercent(record[p[0]], record[p[1]]); });
      values.push(perfPercent(record.attendanceCount, record.attendanceTotal));
      return values.reduce(function(sum, n) { return sum + n; }, 0) / values.length;
    }
    function savePerformanceRecords() {
      try { localStorage.setItem(getPerformanceStorageKey(), JSON.stringify(teacherPerformanceRecords)); } catch (e) {}
    }
    function addPerformanceRecord(event) {
      event.preventDefault();
      var record = {
        name: document.getElementById('perfStudentName').value.trim(),
        section: document.getElementById('perfStudentSection').value.trim(),
        subject: document.getElementById('perfStudentSubject').value,
        teacherAccountId: currentAccountId
      };
      perfScoreFields.forEach(function(field) { record[field[0]] = Number(document.getElementById(field[1]).value); });
      var valid = record.name && record.section;
      perfScoreFields.forEach(function(field) {
        var key = field[0], value = record[key];
        if (!Number.isFinite(value) || value < 0) valid = false;
      });
      [['activityScore','activityMax'],['performanceScore','performanceMax'],['quizScore','quizMax'],['prelimScore','prelimMax'],['midtermScore','midtermMax'],['finalScore','finalMax'],['projectScore','projectMax']].forEach(function(p) {
        if (record[p[0]] > record[p[1]] || record[p[1]] <= 0) valid = false;
      });
      if (record.activityCount > record.activityTotal || record.attendanceCount > record.attendanceTotal ||
          record.activityTotal < 0 || record.attendanceTotal <= 0) valid = false;
      if (!valid) { alert('Please check the entered values. Scores cannot exceed maximum scores, and completed/present counts cannot exceed totals.'); return; }

      record.average = calculatePerformanceAverage(record);
      if (editingPerformanceIndex >= 0) teacherPerformanceRecords[editingPerformanceIndex] = record;
      else {
        var existingIndex = teacherPerformanceRecords.findIndex(function(r) {
          return r.name.toLowerCase() === record.name.toLowerCase() &&
            r.section.toLowerCase() === record.section.toLowerCase() && r.subject === record.subject;
        });
        if (existingIndex >= 0) teacherPerformanceRecords[existingIndex] = record;
        else teacherPerformanceRecords.push(record);
      }
      savePerformanceRecords();
      cancelPerformanceEdit();
      renderTeacherRanking();
      renderDashboardPerformance();
      renderStudentSubjectTabs();
      alert('Student performance saved successfully.');
    }
    function editPerformanceRecord(index) {
      var record = teacherPerformanceRecords[index];
      if (!record) return;
      editingPerformanceIndex = index;
      document.getElementById('perfStudentName').value = record.name;
      document.getElementById('perfStudentSection').value = record.section;
      document.getElementById('perfStudentSubject').value = record.subject;
      perfScoreFields.forEach(function(field) {
        document.getElementById(field[1]).value = record[field[0]];
      });
      document.getElementById('perfSaveBtn').textContent = 'Save Changes';
      document.getElementById('perfCancelEditBtn').classList.remove('hidden');
      document.getElementById('perfStudentName').scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById('perfStudentName').focus();
    }
    function cancelPerformanceEdit() {
      editingPerformanceIndex = -1;
      var form = document.querySelector('.perf-score-form');
      if (form) form.reset();
      var saveBtn = document.getElementById('perfSaveBtn');
      var cancelBtn = document.getElementById('perfCancelEditBtn');
      if (saveBtn) saveBtn.textContent = '+ Save Student Scores';
      if (cancelBtn) cancelBtn.classList.add('hidden');
    }
    function getRankedPerformanceRecords(filter) {
      return teacherPerformanceRecords.filter(function(r) {
        return currentRole !== 'teacher' || r.teacherAccountId === currentAccountId;
      }).filter(function(r) {
        return filter === 'Overall' || r.subject === filter;
      }).slice().sort(function(x, y) {
        return calculatePerformanceAverage(y) - calculatePerformanceAverage(x) || x.name.localeCompare(y.name);
      });
    }
    function renderTeacherRanking() {
      var filterEl = document.getElementById('perfRankingFilter');
      if (!filterEl) return;
      var selectedFilter = filterEl.value || 'Overall';
      var sectionEl = document.getElementById('perfSectionFilter');
      var selectedSection = sectionEl ? (sectionEl.value || 'All') : 'All';
      var sections = Array.from(new Set(teacherPerformanceRecords.map(function(r) { return r.section; }).filter(Boolean))).sort();
      if (sectionEl) {
        var sectionOptions = '<option value="All">All Sections</option>' + sections.map(function(section) { return '<option value="' + escapePerfText(section) + '">' + escapePerfText(section) + '</option>'; }).join('');
        if (sectionEl.innerHTML !== sectionOptions) sectionEl.innerHTML = sectionOptions;
        if (!sections.includes(selectedSection) && selectedSection !== 'All') selectedSection = 'All';
        sectionEl.value = selectedSection;
      }
      var subjects = Array.from(new Set(teacherPerformanceRecords.map(function(r) { return r.subject; }).filter(Boolean)));
      var options = '<option value="Overall">Overall Ranking</option>' + subjects.map(function(subject) { return '<option value="' + escapePerfText(subject) + '">' + escapePerfText(subject) + '</option>'; }).join('');
      if (filterEl.innerHTML !== options) filterEl.innerHTML = options;
      if (!subjects.includes(selectedFilter) && selectedFilter !== 'Overall') selectedFilter = 'Overall';
      filterEl.value = selectedFilter;
      var records = getRankedPerformanceRecords(selectedFilter).filter(function(r) { return selectedSection === 'All' || r.section === selectedSection; });
      var body = document.getElementById('teacherPerformanceRankingBody');
      body.innerHTML = records.length ? records.map(function(r, i) {
        var index = teacherPerformanceRecords.indexOf(r);
        var avg = calculatePerformanceAverage(r);
        return '<tr><td><strong class="perf-rank-number">#' + (i + 1) + '</strong></td><td><strong>' + escapePerfText(r.name) + '</strong></td><td>' + escapePerfText(r.section) + '</td><td>' + escapePerfText(r.subject) + '</td><td><strong>' + avg.toFixed(2) + '%</strong></td><td><button type="button" class="outline-red-btn perf-edit-btn" onclick="editPerformanceRecord(' + index + ')">Edit</button></td></tr>';
      }).join('') : '<tr><td colspan="6" class="perf-empty">No student scores recorded yet. Enter a student’s scores above.</td></tr>';
      var top = records[0];
      document.getElementById('perfRankSummary').innerHTML =
        '<div class="perf-rank-card"><small>Top Student</small><strong>' + (top ? escapePerfText(top.name) : '—') + '</strong></div>' +
        '<div class="perf-rank-card"><small>Highest Average</small><strong>' + (top ? calculatePerformanceAverage(top).toFixed(2) + '%' : '—') + '</strong></div>' +
        '<div class="perf-rank-card"><small>Students Ranked</small><strong>' + records.length + '</strong></div>';
    }

    function renderDashboardPerformance() {
      var teacherPanel = document.getElementById('dashboardTeacherPerformance');
      var studentPanel = document.querySelector('#view-dashboard .floating-panel[style*="margin-top: 20px"]');
      if (!teacherPanel || !studentPanel) return;
      var isTeacher = currentRole === 'teacher';
      studentPanel.classList.toggle('hidden', isTeacher);
      if (!isTeacher) {
        teacherPanel.classList.add('hidden');
        return;
      }
      var top = getRankedPerformanceRecords('Overall').slice(0, 3);
      // Do not show a Top Performing Students panel until grades have actually been entered.
      teacherPanel.classList.toggle('hidden', top.length === 0);
      document.getElementById('dashboardTopStudents').innerHTML = top.length
        ? top.map(function(r, i) { return '<div class="dashboard-top-row"><span><strong>#' + (i + 1) + '</strong> ' + escapePerfText(r.name) + ' <small>· ' + escapePerfText(r.section) + '</small></span><strong>' + calculatePerformanceAverage(r).toFixed(2) + '%</strong></div>'; }).join('')
        : '<p class="perf-empty">No overall student grades have been added yet.</p>';
    }

    var currentStudentSubject = '';
    function renderStudentSubjectTabs() {
      var tabs = document.getElementById('perfSubjectTabs');
      if (!tabs) return;
      var studentName = (document.getElementById('topUserName').textContent || '').trim().toLowerCase();
      var subjects = Array.from(new Set(teacherPerformanceRecords.filter(function(r) { return r.name.toLowerCase() === studentName; }).map(function(r) { return r.subject; }).filter(Boolean)));
      var ownRecords = teacherPerformanceRecords.filter(function(r) { return r.name.toLowerCase() === studentName; });
      var overallBadge = document.querySelector('#view-performance .perf-overall-badge strong');
      if (overallBadge) {
        overallBadge.textContent = ownRecords.length
          ? (ownRecords.reduce(function(total, r) { return total + calculatePerformanceAverage(r); }, 0) / ownRecords.length).toFixed(2) + '%'
          : '—';
      }
      tabs.innerHTML = subjects.length ? subjects.map(function(subject, index) {
        return '<button type="button" class="perf-tab-btn' + (index === 0 ? ' active' : '') + '" data-subject="' + escapePerfText(subject) + '" onclick="renderSubjectPerformance(this.getAttribute(\'data-subject\'), this)">' + escapePerfText(subject) + '</button>';
      }).join('') : '<p class="perf-empty">Your teacher has not recorded any subject scores yet.</p>';
      if (subjects.length) renderSubjectPerformance(subjects[0], tabs.querySelector('button'));
      else {
        document.getElementById('perfSubjTitle').textContent = 'No subject scores yet';
        document.getElementById('perfSubjProf').textContent = 'Your teacher has not entered scores for your account.';
        document.getElementById('perfSubjPercent').textContent = '—';
        document.getElementById('perfSubjEquivalent').textContent = 'No scores yet';
        document.getElementById('perfMetricsGrid').innerHTML = '<div class="floating-panel perf-empty">No scores have been entered for this subject yet.</div>';
        document.getElementById('perfItemizedBody').innerHTML = '<tr><td colspan="5" class="perf-empty">No scores recorded yet.</td></tr>';
      }
    }
    function renderSubjectPerformance(subjKey, btnEl) {
      var data = { title: subjKey };
      if (!data.title) return;
      currentStudentSubject = subjKey;
      if (btnEl) {
        document.querySelectorAll('.perf-tab-btn').forEach(function(button) { button.classList.remove('active'); });
        btnEl.classList.add('active');
      }
      var record = teacherPerformanceRecords.find(function(r) {
        return r.name.toLowerCase() === (document.getElementById('topUserName').textContent || '').trim().toLowerCase() && r.subject === subjKey;
      });
      document.getElementById('perfSubjTitle').textContent = data.title;
      document.getElementById('perfSubjProf').textContent = record
        ? escapePerfText(record.section) + ' • Scores updated by your teacher'
        : 'Your teacher has not entered scores for this subject yet.';
      var metrics = record ? [
        {label:'Activities', count:record.activityCount + ' / ' + record.activityTotal + ' Completed', score:perfPercent(record.activityScore,record.activityMax), detail:record.activityScore + ' / ' + record.activityMax},
        {label:'Performance Tasks', count:'Recorded score', score:perfPercent(record.performanceScore,record.performanceMax), detail:record.performanceScore + ' / ' + record.performanceMax},
        {label:'Quizzes', count:'Recorded score', score:perfPercent(record.quizScore,record.quizMax), detail:record.quizScore + ' / ' + record.quizMax},
        {label:'Prelims', count:'Exam score', score:perfPercent(record.prelimScore,record.prelimMax), detail:record.prelimScore + ' / ' + record.prelimMax},
        {label:'Midterms', count:'Exam score', score:perfPercent(record.midtermScore,record.midtermMax), detail:record.midtermScore + ' / ' + record.midtermMax},
        {label:'Finals', count:'Exam score', score:perfPercent(record.finalScore,record.finalMax), detail:record.finalScore + ' / ' + record.finalMax},
        {label:'Final Project', count:'Recorded score', score:perfPercent(record.projectScore,record.projectMax), detail:record.projectScore + ' / ' + record.projectMax},
        {label:'Attendance', count:record.attendanceCount + ' / ' + record.attendanceTotal + ' Days', score:perfPercent(record.attendanceCount,record.attendanceTotal), detail:'Attendance record'}
      ] : [];
      var average = record ? calculatePerformanceAverage(record) : 0;
      document.getElementById('perfSubjPercent').textContent = record ? average.toFixed(2) + '%' : '—';
      document.getElementById('perfSubjEquivalent').textContent = record ? 'Recorded average' : 'No scores yet';
      document.getElementById('perfTableSub').textContent = 'Complete breakdown for ' + data.title;
      document.getElementById('perfMetricsGrid').innerHTML = metrics.length ? metrics.map(function(m) {
        return '<div class="floating-panel perf-metric-card"><div class="metric-top"><span>' + m.label + '</span><strong>' + m.score.toFixed(2) + '%</strong></div><div class="metric-count">' + escapePerfText(m.count) + '</div><small>' + escapePerfText(m.detail) + '</small></div>';
      }).join('') : '<div class="floating-panel perf-empty">No scores have been entered for this subject yet.</div>';
      var rows = record ? [
        ['Activity', record.activityCount + ' activities completed', record.activityScore + ' / ' + record.activityMax],
        ['Performance Task', 'Performance task', record.performanceScore + ' / ' + record.performanceMax],
        ['Quiz', 'Quiz scores', record.quizScore + ' / ' + record.quizMax],
        ['Prelim Exam', 'Prelim examination', record.prelimScore + ' / ' + record.prelimMax],
        ['Midterm Exam', 'Midterm examination', record.midtermScore + ' / ' + record.midtermMax],
        ['Final Exam', 'Final examination', record.finalScore + ' / ' + record.finalMax],
        ['Final Project', 'Final project', record.projectScore + ' / ' + record.projectMax],
        ['Attendance', 'Attendance record', record.attendanceCount + ' / ' + record.attendanceTotal]
      ] : [];
      document.getElementById('perfItemizedBody').innerHTML = rows.length ? rows.map(function(row) {
        var parts = row[2].split(' / ');
        var pct = perfPercent(parts[0], parts[1]);
        return '<tr><td><strong>' + row[0] + '</strong></td><td>' + row[1] + '</td><td>' + row[2] + '</td><td><strong>' + pct.toFixed(2) + '%</strong></td><td><span class="status-pill present">Recorded</span></td></tr>';
      }).join('') : '<tr><td colspan="5" class="perf-empty">Your teacher has not recorded scores for this subject yet.</td></tr>';
    }

    renderStudentSubjectTabs();
    renderTeacherRanking();

    // Keep teacher and student tabs in sync when the same browser storage is updated.
    window.addEventListener('storage', function(event) {
      if (event.key !== 'classSyncPerformanceRecords') return;
      try {
        var updated = JSON.parse(event.newValue || '[]');
        teacherPerformanceRecords = Array.isArray(updated) ? updated : [];
      } catch (e) {
        teacherPerformanceRecords = [];
      }
      renderTeacherRanking();
      renderStudentSubjectTabs();
      renderDashboardPerformance();
    });


    function getAccountRecord(role) {
      var accounts = [];
      try { accounts = JSON.parse(localStorage.getItem('classsync-accounts') || '[]') || []; } catch (e) {}
      return accounts.find(function(a) {
        return String(a.id).toLowerCase() === String(currentAccountId).toLowerCase() && a.role === role;
      }) || null;
    }
    function getSavedDisplayName(role) {
      var saved = localStorage.getItem('classsync-name-' + role + '-' + (currentAccountId || 'default'));
      var account = getAccountRecord(role);
      return saved || (account && account.name) || (role === 'teacher' ? 'Teacher' : role === 'admin' ? 'Administrator' : 'Student');
    }
    function saveAdminProfile() {
      var field = document.getElementById('adminDisplayName');
      var name = field && field.value.trim();
      if (!name) { alert('Please enter an administrator display name.'); return; }
      localStorage.setItem('classsync-name-admin-' + (currentAccountId || 'default'), name);
      document.getElementById('topUserName').textContent = name;
      document.getElementById('topUserAvatar').src = 'https://ui-avatars.com/api/?name=' + encodeURIComponent(name) + '&background=f60000&color=ffffff';
      alert('Administrator profile saved.');
    }
    function setAdminTheme(mode) {
      document.body.classList.toggle('light-mode', mode === 'light');
      localStorage.setItem('classsync-admin-theme', mode);
      var dark = document.getElementById('adminBtnDark');
      var light = document.getElementById('adminBtnLight');
      if (dark && light) {
        dark.classList.toggle('active', mode === 'dark');
        light.classList.toggle('active', mode === 'light');
      }
      var status = document.getElementById('adminThemeStatusText');
      if (status) status.textContent = 'Administrator theme: ' + (mode === 'light' ? 'Light' : 'Dark');
    }

    function saveAccountProfile() {
      var field = document.getElementById('accountDisplayName');
      var name = field.value.trim();
      if (!name) { alert('Please enter a display name.'); return; }
      localStorage.setItem('classsync-name-' + currentRole + '-' + (currentAccountId || 'default'), name);
      document.getElementById('topUserName').textContent = name;
      document.getElementById('topUserAvatar').src = 'https://ui-avatars.com/api/?name=' + encodeURIComponent(name) + '&background=f60000&color=ffffff';
      renderStudentSubjectTabs();
      renderDashboardPerformance();
      alert('Display name saved.');
    }


    function changeAccountPassword() {
      var current = document.getElementById('currentAccountPassword').value;
      var next = document.getElementById('newAccountPassword').value;
      var confirmNext = document.getElementById('confirmAccountPassword').value;
      if (!current || !next || !confirmNext) { alert('Please complete all password fields.'); return; }
      if (next.length < 8) { alert('New password must contain at least 8 characters.'); return; }
      if (next !== confirmNext) { alert('New password and confirmation do not match.'); return; }
      var accounts = [];
      try { accounts = JSON.parse(localStorage.getItem('classsync-accounts') || '[]') || []; } catch (e) {}
      var account = accounts.find(function(a) {
        return String(a.id).toLowerCase() === String(currentAccountId).toLowerCase() && a.role === currentRole;
      });
      if (!account) { alert('Account record not found. Please contact the administrator.'); return; }
      if (account.password !== current) { alert('Current password is incorrect.'); return; }
      account.password = next;
      localStorage.setItem('classsync-accounts', JSON.stringify(accounts));
      document.getElementById('currentAccountPassword').value = '';
      document.getElementById('newAccountPassword').value = '';
      document.getElementById('confirmAccountPassword').value = '';
      alert('Password changed successfully.');
    }

    // The single role selector in the top bar controls every role-based page.
    function setPerformanceView(role) {
      var isTeacher = role === 'teacher';
      document.getElementById('teacherPerformanceView').classList.toggle('hidden', !isTeacher);
      document.getElementById('studentPerformanceView').classList.toggle('hidden', isTeacher);
      if (isTeacher) renderTeacherRanking();
      else renderStudentSubjectTabs();
    }

    /* =========================================
       UNIFIED ROLE SWITCHER (CLASSES + ATTENDANCE + CHAT)
       ========================================= */
    var currentRole = 'teacher';
    var currentAccountId = '';
    var adminContentFilter = 'all';

    function setAccountRole(role) {
      currentRole = role;
      var isTeacher = (role === 'teacher');
      var isAdmin = (role === 'admin');
      document.getElementById('adminNavItem').classList.toggle('hidden', !isAdmin);
      document.querySelectorAll('.nav-list > li').forEach(function(li) {
        if (li.id !== 'adminNavItem') li.classList.toggle('hidden', isAdmin);
      });
      if (isAdmin) {
        var adminAccount = getAccountRecord('admin');
        var adminName = localStorage.getItem('classsync-name-admin-' + (currentAccountId || 'default')) || (adminAccount && adminAccount.name) || 'Administrator';
        document.getElementById('topUserName').textContent = adminName;
        var adminNameField = document.getElementById('adminDisplayName');
        if (adminNameField) adminNameField.value = adminName;
        var adminTheme = localStorage.getItem('classsync-admin-theme') || 'dark';
        document.body.classList.toggle('light-mode', adminTheme === 'light');
        var adminThemeStatus = document.getElementById('adminThemeStatusText');
        if (adminThemeStatus) adminThemeStatus.textContent = 'Administrator theme: ' + (adminTheme === 'light' ? 'Light' : 'Dark');
        var adminDark = document.getElementById('adminBtnDark'), adminLight = document.getElementById('adminBtnLight');
        if (adminDark && adminLight) { adminDark.classList.toggle('active', adminTheme === 'dark'); adminLight.classList.toggle('active', adminTheme === 'light'); }
        document.getElementById('topUserId').textContent = currentAccountId || 'Admin Account';
        document.getElementById('topUserAvatar').src = 'https://ui-avatars.com/api/?name=' + encodeURIComponent(adminName) + '&background=f60000&color=ffffff';
        document.getElementById('welcomeHeading').textContent = 'Welcome, Administrator!';
        document.querySelectorAll('.page-view').forEach(function(v) { v.classList.toggle('active', v.id === 'view-admin'); });
        renderAdminDashboard();
        return;
      }

      // Sync Attendance Views
      document.getElementById('teacherAttendanceView').classList.toggle('hidden', !isTeacher);
      document.getElementById('studentAttendanceView').classList.toggle('hidden', isTeacher);

      // Sync Chatroom role-specific controls
      document.getElementById('teacherCodeCreatorBox').classList.toggle('hidden', !isTeacher);
      document.getElementById('studentCodeJoinBox').classList.toggle('hidden', isTeacher);

      // Sync Classes Role Buttons & Views
      document.getElementById('teacherCreateClassBtn').classList.toggle('hidden', !isTeacher);
      document.getElementById('studentJoinClassBtn').classList.toggle('hidden', isTeacher);
      document.getElementById('createClassPanel').classList.add('hidden');
      document.getElementById('joinClassPanel').classList.add('hidden');

      if (isTeacher) {
        stopStudentCamera();
        document.getElementById('attPageTitle').textContent = 'Attendance — Teacher Portal';
        document.getElementById('attPageSub').textContent = 'Generate a one-time QR code and view the live student attendance list.';
        document.getElementById('chatRoleTitle').textContent = 'School Messenger — Teacher View';
        document.getElementById('chatRoleSub').textContent = 'Type a custom Group Chat (GC) name to automatically generate its join code.';
        document.getElementById('classesRoleSubtitle').textContent = 'Create a class to begin posting announcements and activities.';
        document.getElementById('msgrRoleBadge').textContent = 'Teacher';

        document.getElementById('topUserName').textContent = getSavedDisplayName('teacher');
        document.getElementById('topUserId').textContent = currentAccountId || 'Teacher Account';
        document.getElementById('welcomeHeading').textContent = 'Welcome, Teacher!';
        document.getElementById('topUserAvatar').src = 'https://ui-avatars.com/api/?name=' + encodeURIComponent(getSavedDisplayName('teacher')) + '&background=f60000&color=ffffff';
      } else {
        document.getElementById('attPageTitle').textContent = 'Attendance — Student Portal';
        document.getElementById('attPageSub').textContent = 'Scan the QR code using your camera and view your attendance history.';
        document.getElementById('chatRoleTitle').textContent = 'School Messenger — Student View';
        document.getElementById('chatRoleSub').textContent = 'Join Group Chats via teacher code • Direct PMs restricted to Teachers only.';
        document.getElementById('classesRoleSubtitle').textContent = 'Join a class using your teacher’s class code to view announcements and activities.';
        document.getElementById('msgrRoleBadge').textContent = 'Student';

        document.getElementById('topUserName').textContent = getSavedDisplayName('student');
        document.getElementById('topUserId').textContent = currentAccountId || 'Student Account';
        document.getElementById('welcomeHeading').textContent = 'Welcome, Student!';
        document.getElementById('topUserAvatar').src = 'https://ui-avatars.com/api/?name=' + encodeURIComponent(getSavedDisplayName('student')) + '&background=f60000&color=ffffff';

        if (!schoolThreads[currentThreadId] || !isThreadVisibleForRole(schoolThreads[currentThreadId])) {
          currentThreadId = null;
        }
      }

      var profileField = document.getElementById('accountDisplayName');
      if (profileField) profileField.value = getSavedDisplayName(role);
      setPerformanceView(role);
      renderStudentSubjectTabs();
      renderDashboardPerformance();
      renderAllClassCards();
      renderClassroomDetailContent();
      if (currentThreadId && schoolThreads[currentThreadId]) openMessengerThread(currentThreadId);
      else renderMessengerSidebar();
    }

    (function() {
      var params = new URLSearchParams(window.location.search);
      var urlRole = params.get('role');
      var accountId = params.get('id') || '';
      if (urlRole === 'student' || urlRole === 'teacher' || urlRole === 'admin') {
        currentAccountId = accountId;
        localStorage.setItem('classsync-current-account', JSON.stringify({ role: urlRole, id: accountId }));
        setAccountRole(urlRole);
        document.getElementById('topUserId').textContent = accountId || (urlRole === 'teacher' ? 'Teacher Account' : 'Student Account');
      } else {
        // Do not allow opening the dashboard directly without a login session.
        var savedAccount = null;
        try { savedAccount = JSON.parse(localStorage.getItem('classsync-current-account') || 'null'); } catch (e) {}
        if (!savedAccount || !['student','teacher','admin'].includes(savedAccount.role)) {
          window.location.replace('Login.html');
        } else {
          currentAccountId = savedAccount.id || '';
          setAccountRole(savedAccount.role);
          document.getElementById('topUserId').textContent = savedAccount.id || (savedAccount.role === 'teacher' ? 'Teacher Account' : 'Student Account');
        }
      }
    })();



    function setAdminContentFilter(filter, btn) {
      adminContentFilter = filter;
      document.querySelectorAll('#adminTab-content .admin-content-filters .admin-tab').forEach(function(b) { b.classList.remove('active'); });
      if (btn) btn.classList.add('active');
      renderAdminContent();
    }
    function teacherDeleteClass(id) {
      var cls = classroomStore[id];
      if (!cls || currentRole !== 'teacher' || cls.createdById !== currentAccountId) return;
      if (!confirm('Move this classroom to the administrator Recycle Bin?')) return;
      var trash = getTrashItems();
      trash.push({kind:'classroom', id:id, item:cls, deletedAt:new Date().toISOString(), deletedBy:currentAccountId});
      saveTrashItems(trash);
      delete classroomStore[id];
      saveClassroomStore();
      if (activeClassroomId === id) backToClassGrid();
      renderAllClassCards();
      alert('Classroom moved to the administrator Recycle Bin.');
    }
    function teacherDeleteCurrentChat() {
      var thread = schoolThreads[currentThreadId];
      if (!thread || currentRole !== 'teacher' || thread.createdById !== currentAccountId) return;
      if (!confirm('Move this chatroom to the administrator Recycle Bin?')) return;
      var trash = getTrashItems();
      trash.push({kind:'chatroom', id:currentThreadId, item:thread, deletedAt:new Date().toISOString(), deletedBy:currentAccountId});
      saveTrashItems(trash);
      delete schoolThreads[currentThreadId];
      delete classJoinCodes[thread.code];
      saveSchoolThreads();
      currentThreadId = null;
      document.getElementById('msgrActiveName').textContent = 'No conversation selected';
      document.getElementById('msgrActiveStatus').textContent = 'Create a group chat or join using a code.';
      document.getElementById('msgrMessagesFeed').innerHTML = '';
      document.getElementById('msgrInfoCodeWrap').classList.add('hidden');
      document.getElementById('teacherDeleteChatBtn').classList.add('hidden');
      renderMessengerSidebar();
      alert('Chatroom moved to the administrator Recycle Bin.');
    }

    /* ADMIN CONSOLE: local-browser prototype storage */
    var ADMIN_ACCOUNTS_KEY = 'classsync-accounts', TRASH_KEY = 'classsync-trash';
    function getAdminAccounts(){try{return JSON.parse(localStorage.getItem(ADMIN_ACCOUNTS_KEY)||'[]')||[];}catch(e){return [];}}
    function saveAdminAccounts(a){localStorage.setItem(ADMIN_ACCOUNTS_KEY,JSON.stringify(a));}
    function getTrashItems(){try{return JSON.parse(localStorage.getItem(TRASH_KEY)||'[]')||[];}catch(e){return [];}}
    function saveTrashItems(a){localStorage.setItem(TRASH_KEY,JSON.stringify(a));}
    function updateCharCount(input,target,max){var el=document.getElementById(target);if(el)el.textContent=input.value.length+' / '+max;}
    function escapeAdmin(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
    function showAdminTab(tab,btn){document.querySelectorAll('.admin-tab-panel').forEach(function(p){p.classList.add('hidden');});document.querySelectorAll('.admin-tab').forEach(function(b){b.classList.remove('active');});document.getElementById('adminTab-'+tab).classList.remove('hidden');if(btn)btn.classList.add('active');if(tab==='accounts')renderAdminAccounts();if(tab==='approvals')renderAdminApprovals();if(tab==='content')renderAdminContent();if(tab==='trash')renderAdminTrash();if(tab==='settings'){var n=document.getElementById('adminDisplayName');if(n)n.value=localStorage.getItem('classsync-name-admin-' + (currentAccountId || 'default'))||'Administrator';}}
    function renderAdminDashboard(){renderAdminAccounts();renderAdminApprovals();renderAdminContent();renderAdminTrash();}
    function adminCreateAccount(e){e.preventDefault();var rows=getAdminAccounts(),id=document.getElementById('adminNewId').value.trim();if(rows.some(function(a){return a.id.toLowerCase()===id.toLowerCase();})){alert('That ID is already registered.');return;}rows.push({id:id,name:document.getElementById('adminNewName').value.trim(),password:document.getElementById('adminNewPassword').value,role:document.getElementById('adminNewRole').value,section:document.getElementById('adminNewSection').value.trim(),active:true,createdAt:new Date().toISOString()});saveAdminAccounts(rows);e.target.reset();renderAdminAccounts();alert('Account registered.');}
    function renderAdminAccounts(){var body=document.getElementById('adminAccountsBody');if(!body)return;var q=((document.getElementById('adminAccountSearch')||{}).value||'').toLowerCase(),all=getAdminAccounts(),rows=all.filter(function(a){return [a.name,a.id,a.role,a.section].join(' ').toLowerCase().includes(q);});body.innerHTML=rows.length?rows.map(function(a){var i=all.findIndex(function(x){return x.id===a.id;});return '<tr><td>'+escapeAdmin(a.name)+'</td><td>'+escapeAdmin(a.id)+'</td><td>'+escapeAdmin(a.role)+'</td><td>'+escapeAdmin(a.section||'—')+'</td><td>'+(a.active?'Active':'Inactive')+'</td><td><button class="outline-red-btn" onclick="adminEditAccount('+i+')">Edit</button> <button class="outline-red-btn" onclick="adminToggleAccount('+i+')">'+(a.active?'Deactivate':'Activate')+'</button> <button class="outline-red-btn" onclick="adminDeleteAccount('+i+')">Delete</button></td></tr>';}).join(''):'<tr><td colspan="6" class="perf-empty">No matching accounts.</td></tr>';}
    function adminEditAccount(i){var a=getAdminAccounts();if(!a[i])return;var name=prompt('Update full name:',a[i].name);if(name===null)return;var section=prompt('Update section (leave blank if not applicable):',a[i].section||'');if(section===null)return;var password=prompt('New password (leave blank to keep current):','');a[i].name=name.trim()||a[i].name;a[i].section=section.trim();if(password)a[i].password=password;saveAdminAccounts(a);renderAdminAccounts();}
    function adminToggleAccount(i){var a=getAdminAccounts();if(!a[i])return;a[i].active=!a[i].active;saveAdminAccounts(a);renderAdminAccounts();}
    function adminDeleteAccount(i){var a=getAdminAccounts();if(!a[i]||!confirm('Delete this account?'))return;a.splice(i,1);saveAdminAccounts(a);renderAdminAccounts();}
    function renderAdminApprovals(){var body=document.getElementById('adminApprovalsBody');if(!body)return;var req=[];Object.keys(classroomStore).forEach(function(id){var c=classroomStore[id];if(c.status==='pending'&&!c.deletedAt)req.push({kind:'Classroom',id:id,name:c.title,owner:c.createdBy||c.teacher,section:c.section||'—'});});Object.keys(schoolThreads).forEach(function(id){var t=schoolThreads[id];if(t.status==='pending'&&!t.deletedAt)req.push({kind:'Chatroom',id:id,name:t.name,owner:t.createdBy||'Teacher',section:'—'});});document.getElementById('adminPendingCount').textContent=req.length;body.innerHTML=req.length?req.map(function(r){return '<tr><td>'+r.kind+'</td><td>'+escapeAdmin(r.name)+'</td><td>'+escapeAdmin(r.section)+' / '+escapeAdmin(r.owner)+'</td><td>Pending</td><td><button class="red-btn" onclick="adminResolveRequest(\''+r.kind+'\',\''+r.id+'\',true)">Approve</button> <button class="outline-red-btn" onclick="adminResolveRequest(\''+r.kind+'\',\''+r.id+'\',false)">Reject</button></td></tr>';}).join(''):'<tr><td colspan="5" class="perf-empty">No pending requests.</td></tr>';}
    function moveToRecycleBin(kind,id){var item=kind==='classroom'?classroomStore[id]:schoolThreads[id];if(!item)return;var t=getTrashItems();t.push({kind:kind,id:id,item:item,deletedAt:new Date().toISOString()});saveTrashItems(t);if(kind==='classroom'){delete classroomStore[id];saveClassroomStore();}else{delete schoolThreads[id];delete classJoinCodes[item.code];saveSchoolThreads();}}
    function adminResolveRequest(kind,id,approve){if(kind==='Classroom'&&classroomStore[id]){if(approve)classroomStore[id].status='approved';else moveToRecycleBin('classroom',id);saveClassroomStore();}if(kind==='Chatroom'&&schoolThreads[id]){if(approve){
        schoolThreads[id].status='approved';
        classJoinCodes[schoolThreads[id].code]=id;
        var approvedThread = schoolThreads[id];
        approvedThread.preview='GC Code: '+approvedThread.code;
        approvedThread.messages = approvedThread.messages || [];
        if (!approvedThread.approvalMessageSent) {
          approvedThread.messages.push({
            sender:'ClassSync Admin', avatar:'https://ui-avatars.com/api/?name=ClassSync+Admin&background=333333&color=fff',
            text:'Your Group Chat has been approved. GC Code: '+approvedThread.code+'. Share this code with your classmates to join.',
            time:new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}),
            senderRole:'admin'
          });
          approvedThread.approvalMessageSent = true;
        }
      }else moveToRecycleBin('chatroom',id);saveSchoolThreads();}renderAdminDashboard();renderAllClassCards();renderMessengerSidebar();alert(approve?'Request approved.':'Request rejected and moved to Recycle Bin.');}
        function renderAdminContent(){var body=document.getElementById('adminContentBody');if(!body)return;var rows=[];if(adminContentFilter==='all'||adminContentFilter==='classroom')Object.keys(classroomStore).forEach(function(id){var c=classroomStore[id];if(!c.deletedAt&&c.status!=='pending')rows.push({kind:'classroom',id:id,name:c.title,owner:c.createdBy||c.teacher});});if(adminContentFilter==='all'||adminContentFilter==='chatroom')Object.keys(schoolThreads).forEach(function(id){var t=schoolThreads[id];if(!t.deletedAt&&t.status!=='pending')rows.push({kind:'chatroom',id:id,name:t.name,owner:t.createdBy||'Teacher'});});body.innerHTML=rows.length?rows.map(function(r){return '<tr><td>'+r.kind+'</td><td>'+escapeAdmin(r.name)+'</td><td>'+escapeAdmin(r.owner)+'</td><td><button class="outline-red-btn" onclick="adminTrashContent(\''+r.kind+'\',\''+r.id+'\')">Move to Recycle Bin</button></td></tr>';}).join(''):'<tr><td colspan="4" class="perf-empty">No active '+(adminContentFilter==='all'?'classes or chats':adminContentFilter==='classroom'?'classes':'chats')+'.</td></tr>';}
    function adminTrashContent(kind,id){if(!confirm('Move this item to the Recycle Bin?'))return;moveToRecycleBin(kind,id);renderAdminDashboard();renderAllClassCards();renderMessengerSidebar();}
    function renderAdminTrash(){var body=document.getElementById('adminTrashBody');if(!body)return;var rows=getTrashItems();body.innerHTML=rows.length?rows.map(function(r,i){return '<tr><td>'+r.kind+'</td><td>'+escapeAdmin(r.item.title||r.item.name)+'</td><td>'+new Date(r.deletedAt).toLocaleString()+'</td><td><button class="red-btn" onclick="restoreTrashItem('+i+')">Restore</button> <button class="outline-red-btn" onclick="permanentlyDeleteTrashItem('+i+')">Delete Forever</button></td></tr>';}).join(''):'<tr><td colspan="4" class="perf-empty">Recycle Bin is empty.</td></tr>';}
    function restoreTrashItem(i){
      var rows=getTrashItems(),r=rows[i];if(!r)return;
      r.item.restoredAt = new Date().toISOString();
      delete r.item.deletedAt;
      if(r.kind==='classroom'){
        classroomStore[r.id]=r.item;
        saveClassroomStore();
      } else {
        schoolThreads[r.id]=r.item;
        if(r.item.code) classJoinCodes[r.item.code]=r.id;
        if(r.item.status==='approved' && r.item.code) r.item.preview='Restored • GC Code: '+r.item.code;
        saveSchoolThreads();
      }
      rows.splice(i,1);saveTrashItems(rows);
      renderAdminDashboard();renderAllClassCards();renderMessengerSidebar();
      alert('Item restored. It is now available in the teacher and student views.');
    }
    function permanentlyDeleteTrashItem(i){var rows=getTrashItems();if(!rows[i]||!confirm('Permanently delete this item? This cannot be undone.'))return;rows.splice(i,1);saveTrashItems(rows);renderAdminTrash();}

    /* =========================================
       TEACHER: ONE-TIME QR WITH TYPED MINUTES
       ========================================= */
    var qrTimerInterval = null;
    var activeSession = null;
    var QR_SESSION_KEY = 'classsync-qr-session';
    var ATTENDANCE_KEY = 'classsync-attendance';
    var QR_LIB_URL = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    var SCANNER_LIB_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js';

    // Load a library only if the HTML page has not already included it.
    function loadLibrary(globalName, url, onReady, onFail) {
      if (window[globalName]) { onReady(); return; }
      var script = document.createElement('script');
      script.src = url;
      script.onload = onReady;
      script.onerror = function() { script.remove(); onFail(); };
      document.head.appendChild(script);
    }

    // Saved in localStorage so other tabs and reloaded pages can see the data.
    function readStored(key, fallback) {
      try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
    }
    function writeStored(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
    }

    function formatTime(sec) {
      var m = Math.floor(sec / 60);
      var s = sec % 60;
      return (m < 10 ? '0' + m : m) + ':' + (s < 10 ? '0' + s : s);
    }

    function generateTeacherQR() {
      loadLibrary('QRCode', QR_LIB_URL, createTeacherQR, function() {
        alert('Unable to load the QR code library. Please check your internet connection.');
      });
    }

    function createTeacherQR() {
      var subject = document.getElementById('qrSubject').value.trim();
      var section = document.getElementById('qrSection').value.trim();
      var minutes = parseFloat(document.getElementById('qrDurationInput').value);
      if (!subject || !section) {
        alert('Please enter both the subject and section.');
        return;
      }

      if (isNaN(minutes) || minutes <= 0) {
        alert('Please enter a valid number of minutes (e.g., 1, 3, 5).');
        return;
      }

      var secondsLeft = Math.round(minutes * 60);
      var sessionToken = Math.random().toString(36).substring(2, 8).toUpperCase();
      var expiresAt = Date.now() + (secondsLeft * 1000);

      activeSession = {
        subject: subject,
        section: section,
        token: sessionToken,
        expiresAt: expiresAt,
        usedByAccount: {}
      };
      writeStored(QR_SESSION_KEY, activeSession);

      document.getElementById('qrPlaceholder').classList.add('hidden');
      document.getElementById('qrActiveBox').classList.remove('hidden');
      document.getElementById('qrExpiredOverlay').classList.add('hidden');

      var badge = document.getElementById('qrStatusBadge');
      badge.textContent = '● ACTIVE QR';
      badge.className = 'qr-badge active';

      document.getElementById('qrSelectedClass').textContent = subject;

      var qrContainer = document.getElementById('qrcode');
      qrContainer.innerHTML = '';
      new QRCode(qrContainer, {
        // Only the token is needed; a short payload gives larger, easier-to-scan squares.
        text: JSON.stringify({ token: sessionToken }),
        width: 190,
        height: 190,
        colorDark: "#000000",
        colorLight: "#ffffff",
        correctLevel: QRCode.CorrectLevel.M
      });
      // White margin around the code so scanners can find it, including in dark mode.
      Array.prototype.forEach.call(qrContainer.querySelectorAll('canvas, img'), function(node) {
        node.style.background = '#ffffff';
        node.style.padding = '16px';
        node.style.boxSizing = 'content-box';
        node.style.maxWidth = 'calc(100% - 32px)';
        node.style.height = 'auto';
      });

      clearInterval(qrTimerInterval);
      var timerEl = document.getElementById('qrTimerText');
      timerEl.textContent = formatTime(secondsLeft);
      timerEl.classList.remove('expired');

      qrTimerInterval = setInterval(function() {
        secondsLeft = Math.ceil((expiresAt - Date.now()) / 1000);
        if (secondsLeft <= 0) {
          clearInterval(qrTimerInterval);
          timerEl.textContent = '00:00';
          timerEl.classList.add('expired');
          badge.textContent = '✕ EXPIRED';
          badge.className = 'qr-badge expired';
          document.getElementById('qrExpiredOverlay').classList.remove('hidden');
        } else {
          timerEl.textContent = formatTime(secondsLeft);
        }
      }, 1000);
    }

    /* =========================================
       STUDENT: CAMERA QR SCANNER & LOCKED RECORD
       ========================================= */
    var html5QrScanner = null;

    function toggleStudentCamera() {
      var wrapper = document.getElementById('cameraWrapper');
      if (!wrapper.classList.contains('hidden')) {
        stopStudentCamera();
        return;
      }

      wrapper.classList.remove('hidden');
      document.getElementById('toggleCameraBtn').textContent = '⏹ Stop Camera';

      document.getElementById('scanFeedbackMsg').classList.add('hidden');
      loadLibrary('Html5Qrcode', SCANNER_LIB_URL, startScanner, function() {
        stopStudentCamera();
        showScanMessage('Unable to load the camera scanner library. Please check your connection.', false);
      });
    }

    function startScanner() {
      // Skip if the camera was closed while loading, or is already running.
      if (html5QrScanner || document.getElementById('cameraWrapper').classList.contains('hidden')) return;

      var scanner = new Html5Qrcode("qr-reader");
      var handled = false;
      html5QrScanner = scanner;
      scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: function(w, h) {
            var side = Math.max(50, Math.floor(Math.min(w, h) * 0.75));
            return { width: side, height: side };
          } },
        function(decodedText) {
          if (handled) return; // the camera can report the same code several times
          handled = true;
          stopStudentCamera();
          processScannedQR(decodedText);
        },
        function() {}
      ).then(function() {
        // Camera was closed while it was still starting.
        if (html5QrScanner !== scanner) releaseScanner(scanner);
      }).catch(function() {
        if (html5QrScanner !== scanner) return;
        html5QrScanner = null;
        stopStudentCamera();
        showScanMessage('Camera could not start. Allow camera access, and open the site over https:// or localhost.', false);
      });
    }

    function releaseScanner(scanner) {
      // stop() throws immediately if the camera has not finished starting.
      try {
        scanner.stop().then(function() { scanner.clear(); }).catch(function() {});
      } catch (e) {}
    }

    function stopStudentCamera() {
      var wrapper = document.getElementById('cameraWrapper');
      if (wrapper) wrapper.classList.add('hidden');
      var btn = document.getElementById('toggleCameraBtn');
      if (btn) btn.textContent = '📷 Open Camera to Scan';

      if (html5QrScanner) {
        var scanner = html5QrScanner;
        html5QrScanner = null;
        releaseScanner(scanner);
      }
    }

    function processScannedQR(rawData) {
      var scannedToken = rawData;
      try {
        var parsed = JSON.parse(rawData);
        if (parsed && parsed.token) scannedToken = parsed.token;
      } catch (e) {}

      activeSession = readStored(QR_SESSION_KEY, null);

      if (!activeSession) {
        showScanMessage('No active QR code session found. Please ask your teacher to generate one.', false);
        return;
      }
      if (Date.now() > activeSession.expiresAt) {
        showScanMessage('This QR code has expired. Please request a new QR code from your teacher.', false);
        return;
      }
      var studentAccountKey = String(currentAccountId || getStudentKey()).trim();
      if (!studentAccountKey) {
        showScanMessage('Unable to identify your student account. Please log in again.', false);
        return;
      }
      if (scannedToken !== activeSession.token) {
        showScanMessage('Invalid QR code scanned.', false);
        return;
      }

      // Each registered account may use this active QR once. One student's scan
      // must not block every other student in the class.
      activeSession.usedByAccount = activeSession.usedByAccount || {};
      if (activeSession.usedByAccount[studentAccountKey]) {
        showScanMessage('Your account has already recorded attendance for this QR session.', false);
        return;
      }
      activeSession.usedByAccount[studentAccountKey] = new Date().toISOString();
      writeStored(QR_SESSION_KEY, activeSession);

      var now = new Date();
      var timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      var dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

      var records = readStored(ATTENDANCE_KEY, []);
      // Guard against duplicate records if the same account scans again.
      if (records.some(function(r) {
        return String(r.sessionToken || '') === String(activeSession.token) &&
               String(r.accountId || r.studentKey || '') === studentAccountKey;
      })) {
        showScanMessage('Your attendance is already recorded for this QR session.', false);
        return;
      }
      records.push({
        accountId: studentAccountKey,
        sessionToken: activeSession.token,
        studentKey: studentAccountKey,
        name: (document.getElementById('topUserName').textContent || 'Student').trim(),
        subject: activeSession.subject,
        section: activeSession.section || '',
        date: dateStr,
        time: timeStr
      });
      writeStored(ATTENDANCE_KEY, records);
      renderAttendance();

      showScanMessage('✓ Attendance recorded for ' + activeSession.subject + ' (' + timeStr + ')!', true);
    }

    function getStudentKey() {
      return (document.getElementById('topUserId').textContent || 'Student').trim();
    }

    function escapeAttendanceText(value) {
      return String(value).replace(/[&<>"']/g, function(c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }

    // Draws both attendance tables from saved records. Empty-state rows stay until there is data.
    function renderAttendance() {
      var records = readStored(ATTENDANCE_KEY, []);
      var present = '<td><span class="status-pill present">Present</span></td>';
      var cell = function(v) { return '<td>' + escapeAttendanceText(v || '—') + '</td>'; };

      // Populate filter choices from the saved attendance data.
      var sectionFilter = document.getElementById('attendanceSectionFilter');
      var subjectFilter = document.getElementById('attendanceSubjectFilter');
      function refreshFilter(select, values, allLabel) {
        if (!select) return '';
        var selected = select.value;
        select.innerHTML = '<option value="">' + allLabel + '</option>' + values.map(function(v) {
          return '<option value="' + escapeAttendanceText(v) + '">' + escapeAttendanceText(v) + '</option>';
        }).join('');
        if (values.indexOf(selected) !== -1) select.value = selected;
        return select.value;
      }
      var sections = Array.from(new Set(records.map(function(r) { return r.section || ''; }).filter(Boolean))).sort();
      var subjects = Array.from(new Set(records.map(function(r) { return r.subject || ''; }).filter(Boolean))).sort();
      var selectedSection = refreshFilter(sectionFilter, sections, 'All Sections');
      var selectedSubject = refreshFilter(subjectFilter, subjects, 'All Subjects');
      var visibleRecords = records.filter(function(r) {
        return (!selectedSection || (r.section || '') === selectedSection) &&
               (!selectedSubject || (r.subject || '') === selectedSubject);
      });

      var teacherBody = document.getElementById('teacherStudentTableBody');
      if (teacherBody) {
        if (visibleRecords.length) {
          teacherBody.innerHTML = visibleRecords.map(function(r) {
            return '<tr>' + cell(r.studentKey) + cell(r.name) + cell(r.section) + cell(r.subject) + cell(r.time) + present + '</tr>';
          }).join('');
        } else {
          teacherBody.innerHTML = '<tr><td colspan="6" class="perf-empty">No attendance records match the selected section and subject.</td></tr>';
        }
        var count = document.getElementById('teacherPresentCount');
        if (count) count.textContent = visibleRecords.length + ' Present';
      }

      // A student sees only their own history.
      var studentBody = document.getElementById('studentHistoryBody');
      if (studentBody && currentRole === 'student') {
        var mine = records.filter(function(r) { return String(r.accountId || r.studentKey) === String(currentAccountId || getStudentKey()); });
        if (mine.length) {
          studentBody.innerHTML = mine.slice().reverse().map(function(r) {
            return '<tr>' + cell(r.date) + cell(r.subject) + cell(r.time) + present + '</tr>';
          }).join('');
        } else {
          studentBody.innerHTML = '<tr><td colspan="4" class="perf-empty">No attendance history yet.</td></tr>';
        }
      }
    }

    // Update the teacher's list live when a student tab records attendance.
    window.addEventListener('storage', function(event) {
      if (event.key === ATTENDANCE_KEY) renderAttendance();
    });
    renderAttendance();

    function showScanMessage(msg, isSuccess) {
      var el = document.getElementById('scanFeedbackMsg');
      el.textContent = msg;
      el.className = 'scan-feedback ' + (isSuccess ? 'success' : 'error');
      el.classList.remove('hidden');
    }

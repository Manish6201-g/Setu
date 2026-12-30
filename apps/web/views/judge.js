import { api } from '../api.js?v=7';
import { esc, fmtIst } from '../state.js';
import { icon } from '../icons.js';
import { kpiCard, badge, statusBadge, openModal, closeModal, confirmAction, toast } from '../components.js';

export async function renderJudgePortal(el, section, user, ctx) {
  const data = await api('/api/v1/my/judge');
  if (!data.judge) {
    el.innerHTML = `<div class="alert alert-amber">${icon('alert', 18)}<div>No judge profile linked to this account yet.</div></div>`;
    return;
  }

  if (section === 'rubric') return renderRubric(el, data.rubric);
  if (section === 'notifications') return renderNotifications(el, data.notifications);
  if (section === 'teams') return renderAssignedTeams(el, data, ctx);

  const st = data.stats || {};
  el.innerHTML = `
    <div class="card" style="background:linear-gradient(125deg,var(--navy-900),var(--navy-700));color:#fff;border:0">
      <div class="card-body row-between">
        <div>
          <div class="row" style="gap:8px;margin-bottom:6px">${badge(data.judge.judge_code, 'blue')} ${badge('Independent Evaluation', 'navy')}</div>
          <h2 style="font-size:22px">${esc(data.judge.full_name)}</h2>
          <p style="color:#e2d1b8;margin-top:3px">${esc(data.judge.organisation || '')} • ${esc(data.judge.expertise || '')}</p>
        </div>
        <div style="text-align:end;font-size:12.5px;color:#f0c473">
          ${(data.labAssignments || []).map((l) => `<div><strong>${esc(l.lab_code)}</strong> • ${esc(l.duty_date)} • Report ${esc(l.reporting_time)}</div>`).join('') || '<div>No lab shift scheduled</div>'}
        </div>
      </div>
    </div>

    <div class="kpi-grid">
      ${kpiCard({ label: 'Assigned Teams', value: st.assigned || 0, meta: 'Strictly isolated team list', iconName: 'teams', tone: 'navy' })}
      ${kpiCard({ label: 'Submitted (Locked)', value: st.submitted || 0, meta: 'Final evaluations complete', iconName: 'lock', tone: 'green' })}
      ${kpiCard({ label: 'Saved Drafts', value: st.draft || 0, meta: 'Ready to resume', iconName: 'eval', tone: 'amber' })}
      ${kpiCard({ label: 'Pending Review', value: st.pending || 0, meta: 'Awaiting evaluation', iconName: 'clock' })}
    </div>

    <div id="judge-teams-slot"></div>
  `;
  renderAssignedTeams(el.querySelector('#judge-teams-slot'), data, ctx);
}

function renderAssignedTeams(el, data, ctx) {
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">My Assigned Teams (${data.teams.length})</h2>
          <p class="card-subtitle">You only see teams assigned to you. Other judges' marks remain confidential.</p>
        </div>
        ${badge(data.rubric ? `${data.rubric.title} (v${data.rubric.version})` : 'Rubric', 'blue')}
      </div>
      <div class="card-body stack-sm">
        ${data.teams.map((t) => `
          <div style="border:1px solid var(--border);border-radius:var(--radius-md);padding:15px" class="row-between">
            <div style="max-width:650px">
              <div class="row" style="gap:8px;margin-bottom:4px">
                <strong>${esc(t.team_code)} — ${esc(t.name)}</strong>
                ${t.lab_code ? badge(t.lab_code, 'blue') : ''}
                ${t.eval_status === 'submitted' ? badge(`Submitted • ${t.total_score}/${data.rubric?.total_marks || 60}`, 'green') : t.eval_status === 'draft' ? badge(`Draft • ${t.total_score}`, 'amber') : badge('Pending', 'slate')}
                ${t.is_locked ? badge('Locked', 'navy') : ''}
              </div>
              <div style="font-size:13.5px;font-weight:600;color:var(--navy-900)">${esc(t.project_title || 'Project title pending')}</div>
              <p style="font-size:12.5px;color:var(--text-secondary);margin-top:3px">${esc(t.problem_statement || '')}</p>
              <div class="row" style="gap:10px;margin-top:7px;font-size:12px">
                ${t.tech_stack ? `<span style="color:var(--text-muted)">Stack: ${esc(t.tech_stack)}</span>` : ''}
                ${t.repo_url ? `<a href="${esc(t.repo_url)}" target="_blank" rel="noopener">Repo ${icon('external', 12)}</a>` : ''}
                ${t.demo_url ? `<a href="${esc(t.demo_url)}" target="_blank" rel="noopener">Demo ${icon('external', 12)}</a>` : ''}
                ${t.slides_url ? `<a href="${esc(t.slides_url)}" target="_blank" rel="noopener">Slides ${icon('external', 12)}</a>` : ''}
              </div>
            </div>
            <button type="button" class="btn ${t.is_locked ? 'btn-secondary' : 'btn-primary'}" data-eval-team="${esc(t.id)}">
              ${t.is_locked ? 'View Locked Marks' : t.eval_status === 'draft' ? 'Continue Draft' : 'Evaluate Team'}
            </button>
          </div>
        `).join('') || `<div class="empty-state">No teams assigned to you yet.</div>`}
      </div>
    </div>
  `;
  el.querySelectorAll('[data-eval-team]').forEach((b) => b.addEventListener('click', () => {
    const team = data.teams.find((x) => x.id === b.dataset.evalTeam);
    openEvaluationModal(team, data.rubric, ctx.refresh);
  }));
}

function openEvaluationModal(team, rubric, onDone) {
  const existingMap = new Map((team.scores || []).map((s) => [s.criterion_id, s]));
  const locked = Boolean(team.is_locked);

  openModal({
    title: `${locked ? 'Submitted Evaluation' : 'Evaluate'}: ${team.name} (${team.team_code})`,
    large: true,
    bodyHtml: `
      <div class="stack-sm">
        ${locked ? `<div class="alert alert-green">${icon('lock', 16)}<span>This evaluation was submitted on ${esc(fmtIst(team.submitted_at))} and is <strong>locked</strong>. Contact Event Admin for any authorised correction.</span></div>` : ''}
        <div style="background:var(--bg-subtle);border:1px solid var(--border);border-radius:var(--radius-md);padding:12px;font-size:12.5px">
          <strong>${esc(team.project_title || 'Untitled Project')}</strong> — ${esc(team.abstract_text || team.problem_statement || '')}
          <div style="color:var(--text-muted);margin-top:5px">Members: ${team.members.map((m) => esc(m.full_name)).join(', ')}</div>
        </div>
        <form id="eval-form" class="stack-sm">
          ${rubric.criteria.map((c) => {
            const sc = existingMap.get(c.id);
            return `
              <div class="rubric-row">
                <div>
                  <strong>${esc(c.name)}</strong> <span style="color:var(--blue-600);font-size:12px;font-weight:700">(Max ${c.max_marks})</span>
                  <div style="font-size:12px;color:var(--text-muted)">${esc(c.description || '')}</div>
                </div>
                <input type="number" class="input tabular" name="c_${esc(c.id)}" min="0" max="${c.max_marks}" step="0.5" value="${sc ? sc.marks : ''}" ${locked ? 'disabled' : 'required'} placeholder="0–${c.max_marks}" />
              </div>
            `;
          }).join('')}
          <div class="row-between" style="padding:10px 14px;background:var(--navy-900);color:#fff;border-radius:var(--radius-sm)">
            <strong>Total Score</strong>
            <strong id="eval-total" class="tabular" style="font-size:18px">${team.total_score || 0} / ${rubric.total_marks}</strong>
          </div>
          <div class="field">
            <label for="eval-fb">Overall Feedback</label>
            <textarea id="eval-fb" class="textarea" ${locked ? 'disabled' : ''} placeholder="Constructive feedback for the team and organisers…">${esc(team.overall_feedback || '')}</textarea>
          </div>
        </form>
      </div>
    `,
    footerHtml: locked
      ? `<button type="button" class="btn btn-primary" data-close-modal>Close</button>`
      : `
        <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
        <button type="button" class="btn btn-secondary" id="eval-draft-btn">Save Draft</button>
        <button type="button" class="btn btn-primary" id="eval-submit-btn">${icon('lock', 15)} Submit Final Evaluation</button>
      `,
    onMount(d) {
      if (locked) return;
      const calcTotal = () => {
        let sum = 0;
        rubric.criteria.forEach((c) => {
          const val = Number(d.querySelector(`[name="c_${c.id}"]`).value || 0);
          sum += Math.max(0, Math.min(c.max_marks, val));
        });
        d.querySelector('#eval-total').textContent = `${sum} / ${rubric.total_marks}`;
      };
      d.querySelectorAll('[name^="c_"]').forEach((inp) => inp.addEventListener('input', calcTotal));
      calcTotal();

      const draftBtn = d.querySelector('#eval-draft-btn');
      const submitBtn = d.querySelector('#eval-submit-btn');
      let savingEval = false;

      const send = async (submitFinal) => {
        if (savingEval) return;
        savingEval = true;
        if (draftBtn) draftBtn.disabled = true;
        if (submitBtn) submitBtn.disabled = true;
        const scores = rubric.criteria.map((c) => {
          const raw = d.querySelector(`[name="c_${c.id}"]`).value;
          return { criterionId: c.id, marks: raw === '' ? 0 : Number(raw) };
        });
        try {
          await api('/api/v1/evaluations', {
            method: 'POST',
            body: {
              teamId: team.id,
              roundName: team.round_name || 'Final Evaluation',
              overallFeedback: d.querySelector('#eval-fb').value.trim(),
              submit: submitFinal,
              scores,
            },
          });
          closeModal();
          toast(submitFinal ? 'Final evaluation submitted & locked' : 'Draft saved', 'success');
          onDone();
        } catch (err) {
          toast(err.message, 'error');
          savingEval = false;
          if (draftBtn) draftBtn.disabled = false;
          if (submitBtn) submitBtn.disabled = false;
        }
      };

      draftBtn.addEventListener('click', () => send(false));
      submitBtn.addEventListener('click', () => {
        confirmAction({
          title: 'Lock Final Evaluation?',
          message: `Once submitted, your marks for ${team.name} cannot be edited directly. Any future change requires approved Admin correction.`,
          confirmLabel: 'Submit & Lock Marks',
          onConfirm: () => send(true),
        });
      });
    },
  });
}

function renderRubric(el, rubric) {
  el.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div><h2 class="card-title">${esc(rubric?.title || 'Rubric')}</h2><p class="card-subtitle">Version v${rubric?.version || 1} • Max 10 per criterion • Total ${rubric?.total_marks || 60} marks across all tracks</p></div>
      </div>
      <div class="card-body stack-sm">
        ${(rubric?.criteria || []).map((c) => `
          <div class="row-between" style="border-bottom:1px solid var(--border);padding-bottom:10px">
            <div><strong>${esc(c.name)}</strong><div style="font-size:12.5px;color:var(--text-muted)">${esc(c.description || '')}</div></div>
            ${badge(`${c.max_marks} marks`, 'navy')}
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function renderNotifications(el, list) {
  el.innerHTML = `
    <div class="card">
      <div class="card-header"><h2 class="card-title">Judge Notifications</h2></div>
      <div class="card-body stack-sm">
        ${(list || []).map((n) => `
          <div style="border:1px solid var(--border);border-radius:var(--radius-md);padding:13px">
            <div class="row-between"><strong>${esc(n.title)}</strong>${statusBadge(n.priority)}</div>
            <p style="font-size:13px;color:var(--text-secondary);margin-top:4px">${esc(n.message)}</p>
            <span style="font-size:11.5px;color:var(--text-muted)">${esc(fmtIst(n.created_at))}</span>
          </div>
        `).join('') || '<p style="color:var(--text-muted)">No notifications.</p>'}
      </div>
    </div>
  `;
}

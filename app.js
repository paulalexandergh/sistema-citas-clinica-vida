// ==========================================
// 1. CONFIGURACIÓN Y CONSTANTES
// ==========================================
const CONFIG = {
  SUPABASE_URL: "https://uofibbjmynskjrcgtdsk.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_YpjAAi3x0rY-zaJroAr0Ow_pVq3yzL5",
  TOAST_DURATION_MS: 4200,
};

const ROLES = {
  ADMIN: "admin",
  DOCTOR: "doctor",
  PATIENT: "patient",
};

const ROLE_LABELS = {
  [ROLES.ADMIN]: "Administrador",
  [ROLES.DOCTOR]: "Médico",
  [ROLES.PATIENT]: "Paciente",
};

const APPOINTMENT_STATUS = {
  CONFIRMED: "confirmed",
  CANCELLED: "cancelled",
  COMPLETED: "completed",
};

const STATUS_LABELS = {
  [APPOINTMENT_STATUS.CONFIRMED]: "Confirmada",
  [APPOINTMENT_STATUS.CANCELLED]: "Cancelada",
  [APPOINTMENT_STATUS.COMPLETED]: "Atendida",
};

const AVAILABLE_TIMES = [
  "08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30",
  "14:00", "14:30", "15:00", "15:30", "16:00", "16:30",
];

const isSupabaseReady =
  CONFIG.SUPABASE_URL.startsWith("https://") &&
  !CONFIG.SUPABASE_ANON_KEY.includes("PEGA_AQUI");

const db = isSupabaseReady
  ? window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY)
  : null;

// ==========================================
// 2. ESTADO CENTRALIZADO Y UTILIDADES
// ==========================================
const state = {
  user: null,
  profile: null,
  myDoctorProfile: null,
  services: [],
  doctors: [],
  blockedSlots: [],
  users: [],
  patientAppointments: [],
  doctorAppointments: [],
  adminAppointments: [],
  patientViewMode: "upcoming",
  toastTimer: null,
};

const $ = (id) => document.getElementById(id);

function getTodayISO() {
  return new Date().toISOString().slice(0, 10);
}

function escapeHtml(value = "") {
  const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return String(value).replace(/[&<>"']/g, (char) => map[char]);
}

function formatDate(dateString) {
  return new Date(`${dateString}T12:00:00`).toLocaleDateString("es-PE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function showToast(message, isError = false) {
  const el = $("toast");
  el.textContent = message;
  el.classList.remove("hidden", "error");
  if (isError) el.classList.add("error");

  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => el.classList.add("hidden"), CONFIG.TOAST_DURATION_MS);
}

async function withSubmitLock(form, asyncFn) {
  const btn = form.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    await asyncFn();
  } finally {
    if (btn) btn.disabled = false;
  }
}

function openModal(id) { $(id).classList.remove("hidden"); }
function closeModal(id) { $(id).classList.add("hidden"); }

// ==========================================
// 3. CAPA DE DATOS (SUPABASE API)
// ==========================================
const api = {
  async getProfile(userId) {
    const { data, error } = await db
      .from("profiles")
      .select("id, full_name, role")
      .eq("id", userId)
      .single();
    if (error) throw error;
    return data;
  },

  async getReferenceData() {
    const [servicesRes, doctorsRes] = await Promise.all([
      db.from("services").select("id, name, description, active").order("name"),
      db.from("doctors").select("id, full_name, service_id, user_id, active, services(name)").order("full_name"),
    ]);
    if (servicesRes.error) throw servicesRes.error;
    if (doctorsRes.error) throw doctorsRes.error;
    return { services: servicesRes.data, doctors: doctorsRes.data };
  },

  async getBlockedSlots() {
    const { data, error } = await db
      .from("blocked_slots")
      .select("id, doctor_id, block_date, start_time, reason, doctors(full_name)")
      .gte("block_date", getTodayISO())
      .order("block_date", { ascending: true })
      .order("start_time", { ascending: true });
    if (error) throw error;
    return data;
  },

  async getUsers() {
    const { data, error } = await db.rpc("get_users_for_admin");
    if (error) throw error;
    return data;
  },

  async getPatientAppointments() {
    const { data, error } = await db
      .from("appointments")
      .select("id, doctor_id, appointment_date, start_time, status, reason, admin_notes, created_at, doctors(full_name, services(name))")
      .order("appointment_date", { ascending: false })
      .order("start_time", { ascending: false });
    if (error) throw error;
    return data;
  },

  // F17: Citas asignadas al médico autenticado (filtrado por RLS)
  async getDoctorAppointments() {
    const { data, error } = await db
      .from("appointments")
      .select("id, appointment_date, start_time, status, reason, completed_at, profiles(full_name)")
      .order("appointment_date", { ascending: true })
      .order("start_time", { ascending: true });
    if (error) throw error;
    return data;
  },

  async getAdminAppointments() {
    const { data, error } = await db
      .from("appointments")
      .select("id, doctor_id, appointment_date, start_time, status, reason, admin_notes, created_at, profiles(full_name), doctors(full_name, services(name))")
      .order("appointment_date", { ascending: false })
      .order("start_time", { ascending: false });
    if (error) throw error;
    return data;
  },

  async getUnavailableTimes(doctorId, date) {
    const { data, error } = await db.rpc("get_unavailable_times", {
      p_doctor_id: doctorId,
      p_date: date,
    });
    if (error) throw error;

    const map = new Map();
    data.forEach((item) => map.set(item.start_time.slice(0, 5), item.slot_type));
    return map;
  },
};

// ==========================================
// 4. CAPA DE INTERFAZ (RENDERIZADO DOM)
// ==========================================
const ui = {
  showAuthForm(mode) {
    document.querySelectorAll(".tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === mode);
    });
    $("login-form").classList.toggle("hidden", mode !== "login");
    $("register-form").classList.toggle("hidden", mode !== "register");
  },

  renderSignedOut() {
    $("auth-view").classList.remove("hidden");
    $("app-view").classList.add("hidden");
    $("session-area").innerHTML = "";
  },

  renderSignedIn() {
    const role = state.profile?.role || ROLES.PATIENT;
    const displayName = state.profile?.full_name || state.user.email;
    const firstName = (state.profile?.full_name || "usuario").split(" ")[0];

    $("auth-view").classList.add("hidden");
    $("app-view").classList.remove("hidden");

    $("session-area").innerHTML = `
      <span>${escapeHtml(displayName)}</span>
      <button class="btn secondary" id="logout-btn" type="button">Cerrar sesión</button>
    `;

    $("welcome-title").textContent = `Hola, ${firstName}`;
    $("role-chip").textContent = ROLE_LABELS[role] || "Paciente";

    if (role === ROLES.ADMIN) {
      $("welcome-subtitle").textContent = "Administra la agenda, usuarios, reportes y recursos de la clínica.";
    } else if (role === ROLES.DOCTOR) {
      $("welcome-subtitle").textContent = "Revisa tu agenda de pacientes y registra las atenciones realizadas.";
    } else {
      $("welcome-subtitle").textContent = "Desde aquí puedes reservar, reprogramar y consultar tus citas.";
    }

    $("patient-view").classList.toggle("hidden", role !== ROLES.PATIENT);
    $("doctor-view").classList.toggle("hidden", role !== ROLES.DOCTOR);
    $("admin-view").classList.toggle("hidden", role !== ROLES.ADMIN);
  },

  renderReferenceData() {
    const activeServices = state.services.filter((s) => s.active);
    const activeDoctors = state.doctors.filter((d) => d.active);

    const activeServiceOpts = activeServices
      .map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`)
      .join("");

    $("service-select").innerHTML = `<option value="">Selecciona especialidad</option>${activeServiceOpts}`;
    $("doctor-service").innerHTML = activeServiceOpts;
    $("block-doctor").innerHTML =
      `<option value="">Selecciona médico</option>` +
      activeDoctors.map((d) => `<option value="${d.id}">${escapeHtml(d.full_name)}</option>`).join("");

    $("service-list").innerHTML =
      state.services
        .map((s) => `
          <div class="simple-list-item ${s.active ? "" : "inactive-item"}">
            <div>
              <strong>${escapeHtml(s.name)}</strong>
              <small>${s.active ? "Activa" : "Inactiva"}</small>
            </div>
            <button class="btn secondary sm" type="button" data-toggle-service="${s.id}" data-active="${s.active}">
              ${s.active ? "Desactivar" : "Activar"}
            </button>
          </div>
        `)
        .join("") || "<small>No hay especialidades.</small>";

    $("doctor-list").innerHTML =
      state.doctors
        .map((d) => `
          <div class="simple-list-item ${d.active ? "" : "inactive-item"}">
            <div>
              <strong>${escapeHtml(d.full_name)}</strong>
              <small>${escapeHtml(d.services?.name || "")} · ${d.active ? "Activo" : "Inactivo"}</small>
            </div>
            <button class="btn secondary sm" type="button" data-toggle-doctor="${d.id}" data-active="${d.active}">
              ${d.active ? "Desactivar" : "Activar"}
            </button>
          </div>
        `)
        .join("") || "<small>No hay médicos.</small>";
  },

  renderBlockedSlots() {
    $("block-list").innerHTML =
      state.blockedSlots
        .map((b) => `
          <div class="simple-list-item">
            <div>
              <strong>${formatDate(b.block_date)} · ${b.start_time.slice(0, 5)} — ${escapeHtml(b.doctors?.full_name || "")}</strong>
              <small>${escapeHtml(b.reason || "Horario bloqueado")}</small>
            </div>
            <button class="btn danger sm" type="button" data-unblock="${b.id}">Desbloquear</button>
          </div>
        `)
        .join("") || "<small>No hay horarios bloqueados próximamente.</small>";
  },

  // F23: Tabla de usuarios con rol (Paciente / Médico / Admin) y vinculación de médico
  renderUsers() {
    if (!state.users.length) {
      $("admin-users").innerHTML = '<tr><td colspan="5">No hay usuarios registrados.</td></tr>';
      return;
    }

    $("admin-users").innerHTML = state.users
      .map((u) => {
        const isSelf = u.id === state.user.id;
        const isDoctor = u.role === ROLES.DOCTOR;

        const doctorOptions = state.doctors
          .map((d) => {
            const takenByOther = d.user_id && d.user_id !== u.id;
            return `<option value="${d.id}" ${u.doctor_id === d.id ? "selected" : ""} ${takenByOther ? "disabled" : ""}>
              ${escapeHtml(d.full_name)}${takenByOther ? " (asignado)" : ""}
            </option>`;
          })
          .join("");

        return `
          <tr>
            <td><strong>${escapeHtml(u.full_name)}</strong>${isSelf ? ' <small class="muted">(Tú)</small>' : ""}</td>
            <td>${escapeHtml(u.email || "—")}</td>
            <td><span class="chip">${ROLE_LABELS[u.role] || u.role}</span></td>
            <td>
              <select data-user-role="${u.id}" aria-label="Cambiar rol" ${isSelf ? "disabled" : ""}>
                <option value="patient" ${u.role === ROLES.PATIENT ? "selected" : ""}>Paciente</option>
                <option value="doctor" ${u.role === ROLES.DOCTOR ? "selected" : ""}>Médico</option>
                <option value="admin" ${u.role === ROLES.ADMIN ? "selected" : ""}>Administrador</option>
              </select>
            </td>
            <td>
              ${
                isDoctor
                  ? `<select data-link-doctor="${u.id}" aria-label="Vincular médico">
                      <option value="">Sin vincular</option>
                      ${doctorOptions}
                    </select>`
                  : '<span class="muted">—</span>'
              }
            </td>
          </tr>
        `;
      })
      .join("");
  },

  // F17 y F20: Agenda del médico con botón de Atendida / Desmarcar
  renderDoctorAppointments() {
    const linked = Boolean(state.myDoctorProfile);
    $("doctor-unlinked-notice").classList.toggle("hidden", linked);

    const today = getTodayISO();
    const filterDate = $("doctor-filter-date").value;
    const filterStatus = $("doctor-filter-status").value;

    const filtered = state.doctorAppointments.filter((a) => {
      if (filterDate && a.appointment_date !== filterDate) return false;
      if (filterStatus && a.status !== filterStatus) return false;
      return true;
    });

    const stats = [
      ["Citas de hoy", state.doctorAppointments.filter((a) => a.appointment_date === today && a.status !== APPOINTMENT_STATUS.CANCELLED).length],
      ["Pendientes por atender", state.doctorAppointments.filter((a) => a.status === APPOINTMENT_STATUS.CONFIRMED).length],
      ["Atendidas", state.doctorAppointments.filter((a) => a.status === APPOINTMENT_STATUS.COMPLETED).length],
    ];

    $("doctor-stats").innerHTML = stats
      .map(([label, count]) => `<div class="stat"><span>${label}</span><strong>${count}</strong></div>`)
      .join("");

    if (!filtered.length) {
      $("doctor-appointments").innerHTML = '<tr><td colspan="5">No hay citas agendadas para mostrar.</td></tr>';
      return;
    }

    $("doctor-appointments").innerHTML = filtered
      .map((a) => {
        let actionHtml = '<span class="muted">—</span>';
        if (a.status === APPOINTMENT_STATUS.CONFIRMED) {
          actionHtml = `<button class="btn primary sm" type="button" data-attend="${a.id}" data-value="true">Marcar atendida</button>`;
        } else if (a.status === APPOINTMENT_STATUS.COMPLETED) {
          actionHtml = `<button class="btn secondary sm" type="button" data-attend="${a.id}" data-value="false">Desmarcar</button>`;
        }

        return `
          <tr>
            <td>${formatDate(a.appointment_date)}<br><b>${a.start_time.slice(0, 5)}</b></td>
            <td><strong>${escapeHtml(a.profiles?.full_name || "Paciente")}</strong></td>
            <td>${escapeHtml(a.reason || "Sin motivo indicado")}</td>
            <td><span class="status ${a.status}">${STATUS_LABELS[a.status] || a.status}</span></td>
            <td>${actionHtml}</td>
          </tr>
        `;
      })
      .join("");
  },

  renderPatientAppointments() {
    const today = getTodayISO();
    const filterDate = $("patient-filter-date").value;
    const filterStatus = $("patient-filter-status").value;

    const filtered = state.patientAppointments.filter((a) => {
      const isUpcoming = a.appointment_date >= today && a.status === APPOINTMENT_STATUS.CONFIRMED;
      if (state.patientViewMode === "upcoming" && !isUpcoming) return false;
      if (state.patientViewMode === "history" && isUpcoming) return false;
      if (filterDate && a.appointment_date !== filterDate) return false;
      if (filterStatus && a.status !== filterStatus) return false;
      return true;
    });

    if (!filtered.length) {
      const emptyMsg =
        state.patientViewMode === "upcoming"
          ? "No tienes citas próximas con los filtros actuales."
          : "No hay citas en tu historial.";
      $("my-appointments").innerHTML = `<div class="empty">${emptyMsg}</div>`;
      return;
    }

    $("my-appointments").innerHTML = filtered
      .map((a) => {
        const canModify = a.status === APPOINTMENT_STATUS.CONFIRMED && a.appointment_date >= today;
        return `
          <article class="appointment-card">
            <div>
              <strong>${formatDate(a.appointment_date)} · ${a.start_time.slice(0, 5)}</strong>
              <small>${escapeHtml(a.doctors?.full_name || "Médico")}</small>
            </div>
            <div>
              <strong>${escapeHtml(a.doctors?.services?.name || "")}</strong>
              <small>${escapeHtml(a.reason || "Sin motivo indicado")}</small>
            </div>
            <div><span class="status ${a.status}">${STATUS_LABELS[a.status] || a.status}</span></div>
            <div class="card-actions">
              <button class="btn secondary sm" type="button" data-detail="${a.id}">Detalle</button>
              ${canModify ? `<button class="btn secondary sm" type="button" data-reschedule="${a.id}">Reprogramar</button>` : ""}
              ${canModify ? `<button class="btn danger sm" type="button" data-cancel="${a.id}">Cancelar</button>` : ""}
            </div>
          </article>
        `;
      })
      .join("");
  },

  renderAdminAppointments() {
    const filtered = getFilteredAdminAppointments();
    const today = getTodayISO();

    const stats = [
      ["Citas en reporte", filtered.length],
      ["Citas de hoy", filtered.filter((a) => a.appointment_date === today).length],
      ["Confirmadas", filtered.filter((a) => a.status === APPOINTMENT_STATUS.CONFIRMED).length],
    ];

    $("admin-stats").innerHTML = stats
      .map(([label, count]) => `<div class="stat"><span>${label}</span><strong>${count}</strong></div>`)
      .join("");

    if (!filtered.length) {
      $("admin-appointments").innerHTML = '<tr><td colspan="7">No hay citas que coincidan con el filtro.</td></tr>';
      return;
    }

    $("admin-appointments").innerHTML = filtered
      .map((a) => `
        <tr>
          <td>${formatDate(a.appointment_date)}<br><b>${a.start_time.slice(0, 5)}</b></td>
          <td>${escapeHtml(a.profiles?.full_name || "")}</td>
          <td>${escapeHtml(a.doctors?.full_name || "")}</td>
          <td>${escapeHtml(a.doctors?.services?.name || "")}</td>
          <td>
            ${escapeHtml(a.reason || "—")}
            ${a.admin_notes ? `<br><span class="note-badge">Nota: ${escapeHtml(a.admin_notes)}</span>` : ""}
          </td>
          <td><span class="status ${a.status}">${STATUS_LABELS[a.status] || a.status}</span></td>
          <td>
            <div class="action-row">
              <select data-status="${a.id}" aria-label="Cambiar estado">
                ${Object.entries(STATUS_LABELS)
                  .map(([val, label]) => `<option value="${val}" ${a.status === val ? "selected" : ""}>${label}</option>`)
                  .join("")}
              </select>
              <button class="btn secondary sm" type="button" data-note="${a.id}">Nota</button>
            </div>
          </td>
        </tr>
      `)
      .join("");
  },
};

function getFilteredAdminAppointments() {
  const from = $("admin-filter-from").value;
  const to = $("admin-filter-to").value;
  const status = $("admin-filter-status").value;

  return state.adminAppointments.filter((a) => {
    if (from && a.appointment_date < from) return false;
    if (to && a.appointment_date > to) return false;
    if (status && a.status !== status) return false;
    return true;
  });
}

// ==========================================
// 5. CONTROLADORES DE FLUJO
// ==========================================
async function refreshViews() {
  try {
    const { services, doctors } = await api.getReferenceData();
    state.services = services;
    state.doctors = doctors;
    ui.renderReferenceData();

    if (state.profile.role === ROLES.ADMIN) {
      const [appointments, blocked, users] = await Promise.all([
        api.getAdminAppointments(),
        api.getBlockedSlots(),
        api.getUsers(),
      ]);
      state.adminAppointments = appointments;
      state.blockedSlots = blocked;
      state.users = users;
      ui.renderAdminAppointments();
      ui.renderBlockedSlots();
      ui.renderUsers();
    } else if (state.profile.role === ROLES.DOCTOR) {
      state.myDoctorProfile = doctors.find((d) => d.user_id === state.user.id) || null;
      state.doctorAppointments = await api.getDoctorAppointments();
      ui.renderDoctorAppointments();
    } else {
      state.patientAppointments = await api.getPatientAppointments();
      ui.renderPatientAppointments();
    }
  } catch (error) {
    showToast(error.message || "No se pudieron cargar los datos.", true);
  }
}

async function handleSession(user, expectedLoginRole = null) {
  try {
    const profile = await api.getProfile(user.id);

    // Validar selector de perfil en el login (los admins entran siempre)
    if (expectedLoginRole && profile.role !== ROLES.ADMIN && profile.role !== expectedLoginRole) {
      await db.auth.signOut();
      const msg =
        expectedLoginRole === ROLES.DOCTOR
          ? "Esta cuenta no tiene perfil de Médico. Ingresa como Paciente."
          : "Esta cuenta tiene perfil de Médico. Selecciona la opción 'Médico' para ingresar.";
      showToast(msg, true);
      return;
    }

    state.user = user;
    state.profile = profile;
    ui.renderSignedIn();
    await refreshViews();
  } catch (error) {
    showToast(error.message || "No se pudo cargar el perfil.", true);
  }
}

async function populateTimeSlots(doctorId, date, containerEl, hiddenInputEl) {
  hiddenInputEl.value = "";
  if (!doctorId || !date) {
    containerEl.innerHTML = '<span class="hint">Selecciona médico y fecha para ver los horarios.</span>';
    return;
  }

  containerEl.innerHTML = '<span class="hint">Consultando disponibilidad...</span>';

  try {
    const unavailableMap = await api.getUnavailableTimes(doctorId, date);

    containerEl.innerHTML = AVAILABLE_TIMES.map((time) => {
      const reasonType = unavailableMap.get(time);
      if (reasonType) {
        const isBlocked = reasonType === "blocked";
        const tooltip = isBlocked ? "Horario bloqueado por la clínica" : "Horario ya reservado";
        return `
          <button type="button" class="time-slot occupied ${isBlocked ? "blocked" : ""}" disabled title="${tooltip}">
            ${time}
          </button>
        `;
      }
      return `<button type="button" class="time-slot" data-time="${time}">${time}</button>`;
    }).join("");
  } catch (error) {
    containerEl.innerHTML = '<span class="hint">Error al cargar horarios.</span>';
    showToast(error.message, true);
  }
}

function bindTimeSlotSelector(containerEl, hiddenInputEl) {
  containerEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".time-slot:not(:disabled)");
    if (!btn) return;
    containerEl.querySelectorAll(".time-slot.selected").forEach((el) => el.classList.remove("selected"));
    btn.classList.add("selected");
    hiddenInputEl.value = btn.dataset.time;
  });
}

function exportAdminReportCSV() {
  const rows = getFilteredAdminAppointments();
  if (!rows.length) {
    showToast("No hay citas filtradas para exportar.", true);
    return;
  }

  const headers = ["Fecha", "Hora", "Paciente", "Médico", "Especialidad", "Estado", "Motivo", "Nota administrativa"];
  const csvLines = [
    headers.join(","),
    ...rows.map((a) =>
      [
        a.appointment_date,
        a.start_time.slice(0, 5),
        a.profiles?.full_name || "",
        a.doctors?.full_name || "",
        a.doctors?.services?.name || "",
        STATUS_LABELS[a.status] || a.status,
        a.reason || "",
        a.admin_notes || "",
      ]
        .map((val) => `"${String(val).replace(/"/g, '""')}"`)
        .join(",")
    ),
  ];

  const blob = new Blob(["\uFEFF" + csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `reporte-citas-${getTodayISO()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("Reporte CSV descargado.");
}

// ==========================================
// 6. EVENT LISTENERS
// ==========================================
function bindEvents() {
  const today = getTodayISO();
  $("appointment-date").min = today;
  $("reschedule-date").min = today;
  $("block-date").min = today;
  $("block-time").innerHTML =
    '<option value="">Selecciona hora</option>' +
    AVAILABLE_TIMES.map((t) => `<option value="${t}">${t}</option>`).join("");

  bindTimeSlotSelector($("time-slots"), $("time-select"));
  bindTimeSlotSelector($("reschedule-slots"), $("reschedule-time"));

  // Tabs de login / registro
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => ui.showAuthForm(btn.dataset.tab));
  });

  // Selector de rol en el login (Paciente / Médico)
  $("login-role-selector").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-login-role]");
    if (!btn) return;
    $("login-role").value = btn.dataset.loginRole;
    document.querySelectorAll(".role-opt").forEach((b) => b.classList.toggle("active", b === btn));
  });

  // Cerrar modales
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  // Cerrar sesión
  $("session-area").addEventListener("click", async (e) => {
    if (e.target.id !== "logout-btn") return;
    const { error } = await db.auth.signOut();
    if (error) showToast(error.message, true);
  });

  // Login
  $("login-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!db) return;
    const expectedRole = $("login-role").value;
    withSubmitLock(e.target, async () => {
      const { data, error } = await db.auth.signInWithPassword({
        email: $("login-email").value.trim(),
        password: $("login-password").value,
      });
      if (error) return showToast(error.message, true);
      await handleSession(data.user, expectedRole);
    });
  });

  // Registro
  $("register-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!db) return;
    withSubmitLock(e.target, async () => {
      const { data, error } = await db.auth.signUp({
        email: $("register-email").value.trim(),
        password: $("register-password").value,
        options: { data: { full_name: $("register-name").value.trim() } },
      });
      if (error) return showToast(error.message, true);
      if (data.session) {
        await handleSession(data.user);
      } else {
        showToast("Cuenta creada. Revisa tu correo para confirmar el registro.");
        ui.showAuthForm("login");
      }
    });
  });

  // Reserva de cita (Paciente)
  $("service-select").addEventListener("change", () => {
    const serviceId = $("service-select").value;
    const filteredDoctors = state.doctors.filter((d) => d.active && d.service_id === serviceId);
    const doctorSelect = $("doctor-select");
    doctorSelect.disabled = !serviceId;
    doctorSelect.innerHTML =
      '<option value="">Selecciona médico</option>' +
      filteredDoctors.map((d) => `<option value="${d.id}">${escapeHtml(d.full_name)}</option>`).join("");
    populateTimeSlots("", "", $("time-slots"), $("time-select"));
  });

  $("appointment-date").addEventListener("change", () => {
    populateTimeSlots($("doctor-select").value, $("appointment-date").value, $("time-slots"), $("time-select"));
  });
  $("doctor-select").addEventListener("change", () => {
    populateTimeSlots($("doctor-select").value, $("appointment-date").value, $("time-slots"), $("time-select"));
  });

  $("booking-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const selectedTime = $("time-select").value;
    if (!selectedTime) return showToast("Selecciona un horario disponible antes de confirmar.", true);

    withSubmitLock(e.target, async () => {
      const payload = {
        p_doctor_id: $("doctor-select").value,
        p_service_id: $("service-select").value,
        p_date: $("appointment-date").value,
        p_start_time: `${selectedTime}:00`,
        p_reason: $("reason").value.trim(),
      };
      const { error } = await db.rpc("book_appointment", payload);
      if (error) {
        showToast(error.message, true);
        await populateTimeSlots($("doctor-select").value, $("appointment-date").value, $("time-slots"), $("time-select"));
        return;
      }
      showToast("¡Cita reservada correctamente!");
      e.target.reset();
      $("doctor-select").disabled = true;
      $("doctor-select").innerHTML = '<option value="">Primero selecciona especialidad</option>';
      populateTimeSlots("", "", $("time-slots"), $("time-select"));
      await refreshViews();
    });
  });

  // Filtros e historial del paciente
  $("patient-appt-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-appt-view]");
    if (!btn) return;
    state.patientViewMode = btn.dataset.apptView;
    document.querySelectorAll(".pill-tab").forEach((b) => b.classList.toggle("active", b === btn));
    ui.renderPatientAppointments();
  });

  $("patient-filter-date").addEventListener("change", () => ui.renderPatientAppointments());
  $("patient-filter-status").addEventListener("change", () => ui.renderPatientAppointments());
  $("patient-clear-filters").addEventListener("click", () => {
    $("patient-filter-date").value = "";
    $("patient-filter-status").value = "";
    ui.renderPatientAppointments();
  });

  // Acciones del paciente (Detalle, Reprogramar, Cancelar)
  $("my-appointments").addEventListener("click", async (e) => {
    const detailBtn = e.target.closest("[data-detail]");
    if (detailBtn) {
      const appt = state.patientAppointments.find((a) => a.id === detailBtn.dataset.detail);
      if (!appt) return;
      $("detail-modal-body").innerHTML = `
        <div class="detail-row"><span>Fecha</span><strong>${formatDate(appt.appointment_date)}</strong></div>
        <div class="detail-row"><span>Hora</span><strong>${appt.start_time.slice(0, 5)}</strong></div>
        <div class="detail-row"><span>Especialidad</span><strong>${escapeHtml(appt.doctors?.services?.name || "")}</strong></div>
        <div class="detail-row"><span>Médico</span><strong>${escapeHtml(appt.doctors?.full_name || "")}</strong></div>
        <div class="detail-row"><span>Estado</span><strong>${STATUS_LABELS[appt.status] || appt.status}</strong></div>
        <div class="detail-row"><span>Motivo</span><strong>${escapeHtml(appt.reason || "Sin motivo")}</strong></div>
      `;
      openModal("detail-modal");
      return;
    }

    const rescheduleBtn = e.target.closest("[data-reschedule]");
    if (rescheduleBtn) {
      const appt = state.patientAppointments.find((a) => a.id === rescheduleBtn.dataset.reschedule);
      if (!appt) return;
      $("reschedule-id").value = appt.id;
      $("reschedule-doctor-id").value = appt.doctor_id;
      $("reschedule-info").textContent = `${appt.doctors?.full_name || "Médico"} — Actual: ${formatDate(appt.appointment_date)} a las ${appt.start_time.slice(0, 5)}`;
      $("reschedule-date").value = appt.appointment_date;
      await populateTimeSlots(appt.doctor_id, appt.appointment_date, $("reschedule-slots"), $("reschedule-time"));
      openModal("reschedule-modal");
      return;
    }

    const cancelBtn = e.target.closest("[data-cancel]");
    if (cancelBtn) {
      if (!confirm("¿Deseas cancelar esta cita?")) return;
      const { error } = await db.rpc("cancel_my_appointment", { p_appointment_id: cancelBtn.dataset.cancel });
      if (error) return showToast(error.message, true);
      showToast("La cita fue cancelada.");
      await refreshViews();
    }
  });

  $("reschedule-date").addEventListener("change", () => {
    populateTimeSlots($("reschedule-doctor-id").value, $("reschedule-date").value, $("reschedule-slots"), $("reschedule-time"));
  });

  $("reschedule-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const newTime = $("reschedule-time").value;
    if (!newTime) return showToast("Selecciona una nueva hora disponible.", true);

    withSubmitLock(e.target, async () => {
      const { error } = await db.rpc("reschedule_my_appointment", {
        p_appointment_id: $("reschedule-id").value,
        p_new_date: $("reschedule-date").value,
        p_new_time: `${newTime}:00`,
      });
      if (error) return showToast(error.message, true);
      showToast("Cita reprogramada con éxito.");
      closeModal("reschedule-modal");
      await refreshViews();
    });
  });

  // Filtros y acciones del MÉDICO (F17 y F20)
  $("doctor-filter-date").addEventListener("change", () => ui.renderDoctorAppointments());
  $("doctor-filter-status").addEventListener("change", () => ui.renderDoctorAppointments());
  $("doctor-today-btn").addEventListener("click", () => {
    $("doctor-filter-date").value = getTodayISO();
    ui.renderDoctorAppointments();
  });
  $("doctor-clear-filters").addEventListener("click", () => {
    $("doctor-filter-date").value = "";
    $("doctor-filter-status").value = "";
    ui.renderDoctorAppointments();
  });

  $("doctor-appointments").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-attend]");
    if (!btn) return;
    const attended = btn.dataset.value === "true";
    btn.disabled = true;

    const { error } = await db.rpc("doctor_set_attendance", {
      p_appointment_id: btn.dataset.attend,
      p_attended: attended,
    });

    if (error) {
      showToast(error.message, true);
      btn.disabled = false;
      return;
    }

    showToast(attended ? "Cita marcada como atendida." : "Cita devuelta a estado confirmada.");
    await refreshViews();
  });

  // Filtros, CSV y acciones del ADMINISTRADOR
  $("admin-filter-from").addEventListener("change", () => ui.renderAdminAppointments());
  $("admin-filter-to").addEventListener("change", () => ui.renderAdminAppointments());
  $("admin-filter-status").addEventListener("change", () => ui.renderAdminAppointments());
  $("admin-clear-filters").addEventListener("click", () => {
    $("admin-filter-from").value = "";
    $("admin-filter-to").value = "";
    $("admin-filter-status").value = "";
    ui.renderAdminAppointments();
  });
  $("export-csv-btn").addEventListener("click", exportAdminReportCSV);

  $("admin-appointments").addEventListener("change", async (e) => {
    const select = e.target.closest("[data-status]");
    if (!select) return;
    const { error } = await db.from("appointments").update({ status: select.value }).eq("id", select.dataset.status);
    if (error) showToast(error.message, true);
    else showToast("Estado actualizado.");
    await refreshViews();
  });

  $("admin-appointments").addEventListener("click", (e) => {
    const noteBtn = e.target.closest("[data-note]");
    if (!noteBtn) return;
    const appt = state.adminAppointments.find((a) => a.id === noteBtn.dataset.note);
    if (!appt) return;
    $("note-appointment-id").value = appt.id;
    $("note-text").value = appt.admin_notes || "";
    openModal("note-modal");
  });

  $("note-form").addEventListener("submit", (e) => {
    e.preventDefault();
    withSubmitLock(e.target, async () => {
      const { error } = await db
        .from("appointments")
        .update({ admin_notes: $("note-text").value.trim() || null })
        .eq("id", $("note-appointment-id").value);
      if (error) return showToast(error.message, true);
      showToast("Observación guardada.");
      closeModal("note-modal");
      await refreshViews();
    });
  });

  $("block-form").addEventListener("submit", (e) => {
    e.preventDefault();
    withSubmitLock(e.target, async () => {
      const { error } = await db.from("blocked_slots").insert({
        doctor_id: $("block-doctor").value,
        block_date: $("block-date").value,
        start_time: `${$("block-time").value}:00`,
        reason: $("block-reason").value.trim() || null,
      });
      if (error) return showToast(error.message, true);
      showToast("Horario bloqueado.");
      e.target.reset();
      await refreshViews();
    });
  });

  $("block-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-unblock]");
    if (!btn) return;
    const { error } = await db.from("blocked_slots").delete().eq("id", btn.dataset.unblock);
    if (error) return showToast(error.message, true);
    showToast("Horario desbloqueado.");
    await refreshViews();
  });

  $("doctor-form").addEventListener("submit", (e) => {
    e.preventDefault();
    withSubmitLock(e.target, async () => {
      const { error } = await db.from("doctors").insert({
        full_name: $("doctor-name").value.trim(),
        service_id: $("doctor-service").value,
      });
      if (error) return showToast(error.message, true);
      e.target.reset();
      showToast("Médico registrado.");
      await refreshViews();
    });
  });

  $("service-form").addEventListener("submit", (e) => {
    e.preventDefault();
    withSubmitLock(e.target, async () => {
      const { error } = await db.from("services").insert({
        name: $("service-name").value.trim(),
        description: $("service-description").value.trim(),
      });
      if (error) return showToast(error.message, true);
      e.target.reset();
      showToast("Especialidad registrada.");
      await refreshViews();
    });
  });

  $("doctor-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-toggle-doctor]");
    if (!btn) return;
    const newActive = btn.dataset.active !== "true";
    const { error } = await db.from("doctors").update({ active: newActive }).eq("id", btn.dataset.toggleDoctor);
    if (error) return showToast(error.message, true);
    showToast(newActive ? "Médico activado." : "Médico desactivado.");
    await refreshViews();
  });

  $("service-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-toggle-service]");
    if (!btn) return;
    const newActive = btn.dataset.active !== "true";
    const { error } = await db.from("services").update({ active: newActive }).eq("id", btn.dataset.toggleService);
    if (error) return showToast(error.message, true);
    showToast(newActive ? "Especialidad activada." : "Especialidad desactivada.");
    await refreshViews();
  });

  // F23: Cambiar rol o vincular médico
  $("admin-users").addEventListener("change", async (e) => {
    const roleSelect = e.target.closest("[data-user-role]");
    if (roleSelect) {
      const roleText = ROLE_LABELS[roleSelect.value] || roleSelect.value;
      if (!confirm(`¿Seguro que deseas cambiar el rol de este usuario a ${roleText}?`)) {
        ui.renderUsers();
        return;
      }
      const { error } = await db.rpc("admin_update_user_role", {
        p_user_id: roleSelect.dataset.userRole,
        p_new_role: roleSelect.value,
      });
      if (error) showToast(error.message, true);
      else showToast("Rol de usuario actualizado.");
      await refreshViews();
      return;
    }

    const linkSelect = e.target.closest("[data-link-doctor]");
    if (linkSelect) {
      const { error } = await db.rpc("admin_link_doctor_user", {
        p_user_id: linkSelect.dataset.linkDoctor,
        p_doctor_id: linkSelect.value || null,
      });
      if (error) showToast(error.message, true);
      else showToast("Vinculación médica actualizada.");
      await refreshViews();
    }
  });

  $("refresh-patient").addEventListener("click", refreshViews);
  $("refresh-doctor").addEventListener("click", refreshViews);
  $("refresh-admin").addEventListener("click", refreshViews);
}

// ==========================================
// 7. INICIALIZACIÓN
// ==========================================
async function init() {
  if (!isSupabaseReady) {
    $("setup-warning").classList.remove("hidden");
    return;
  }

  bindEvents();

  try {
    const { data: { session } } = await db.auth.getSession();
    if (session) {
      await handleSession(session.user);
    } else {
      ui.renderSignedOut();
    }

    db.auth.onAuthStateChange((_event, activeSession) => {
      if (!activeSession) {
        state.user = null;
        state.profile = null;
        state.myDoctorProfile = null;
        ui.renderSignedOut();
      }
    });
  } catch (error) {
    showToast(error.message, true);
  }
}

init();

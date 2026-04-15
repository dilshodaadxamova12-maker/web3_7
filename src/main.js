import Web3 from "web3";
import "./style.css";

const STORAGE_KEY = "educert-chain-demo-v1";
const BASE_URL = import.meta.env.BASE_URL || "./";

const $ = (id) => document.getElementById(id);

const els = {
  connectWallet: $("connect-wallet"),
  demoReset: $("demo-reset"),
  appAlert: $("app-alert"),
  modeStatus: $("mode-status"),
  currentAccount: $("current-account"),
  networkStatus: $("network-status"),
  contractAddress: $("contract-address"),
  studentCount: $("student-count"),
  credentialCount: $("credential-count"),
  grantCount: $("grant-count"),
  txCount: $("tx-count"),
  registerStudent: $("register-student"),
  profileResult: $("profile-result"),
  issueCredential: $("issue-credential"),
  generatedId: $("generated-id"),
  generatedHash: $("generated-hash"),
  copyGenerated: $("copy-generated"),
  verifyCredential: $("verify-credential"),
  verifyResult: $("verify-result"),
  recordCourse: $("record-course"),
  courseResult: $("course-result"),
  grantAccess: $("grant-access"),
  shareResult: $("share-result"),
  registrySearch: $("registry-search"),
  registryList: $("registry-list"),
  refreshRegistry: $("refresh-registry"),
  ledgerList: $("ledger-list"),
  exportDemo: $("export-demo"),
};

const state = {
  mode: "demo",
  account: "",
  config: null,
  web3: null,
  contract: null,
  demo: loadDemoState(),
  lastCredentialId: "",
};

function publicUrl(fileName) {
  return `${BASE_URL}${fileName}`;
}

function loadDemoState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch {
    localStorage.removeItem(STORAGE_KEY);
  }

  return {
    account: createDemoAddress(),
    students: {},
    credentials: {},
    credentialIds: [],
    grants: {},
    blocks: [],
  };
}

function saveDemoState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.demo));
}

function createDemoAddress() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return `0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function setBusy(button, busy) {
  button.disabled = busy;
  button.classList.toggle("loading", busy);
}

function value(id) {
  return $(id).value.trim();
}

function setValue(id, nextValue) {
  $(id).value = nextValue;
}

function showAlert(message, tone = "success") {
  els.appAlert.textContent = message;
  els.appAlert.className = `alert ${tone}`;
  els.appAlert.hidden = false;
  clearTimeout(showAlert.timer);
  showAlert.timer = setTimeout(() => {
    els.appAlert.hidden = true;
  }, 5200);
}

function shortText(text, head = 8, tail = 6) {
  if (!text) return "-";
  if (text.length <= head + tail + 3) return text;
  return `${text.slice(0, head)}...${text.slice(-tail)}`;
}

function formatDate(input) {
  const date = typeof input === "number" ? new Date(input * 1000) : new Date(input);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("uz-UZ", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function stableStringify(input) {
  if (input === null || typeof input !== "object") {
    return JSON.stringify(input);
  }
  if (Array.isArray(input)) {
    return `[${input.map((item) => stableStringify(item)).join(",")}]`;
  }
  const keys = Object.keys(input).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(input[key])}`).join(",")}}`;
}

async function sha256Hex(input) {
  const data = new TextEncoder().encode(String(input));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return `0x${Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function hashObject(input) {
  return sha256Hex(stableStringify(input));
}

async function studentKey(studentId) {
  return sha256Hex(`student:${studentId}`);
}

function toScoreContract(score) {
  return Math.round(Number(score || 0) * 100);
}

function fromScoreContract(score) {
  return Number(score || 0) / 100;
}

function defaultWallet(inputValue) {
  if (inputValue) return inputValue;
  return state.account || state.demo.account;
}

function assertText(text, message) {
  if (!text) throw new Error(message);
}

function assertAddress(address, message) {
  if (!Web3.utils.isAddress(address)) {
    throw new Error(message);
  }
}

async function loadContractConfig() {
  try {
    const response = await fetch(publicUrl("contracts.json"), { cache: "no-store" });
    if (!response.ok) return null;
    const config = await response.json();
    if (!config.deployed || !config.address) return config;

    const artifactResponse = await fetch(publicUrl(config.artifactPath || "EduChainRegistry.json"), {
      cache: "no-store",
    });
    if (!artifactResponse.ok) {
      throw new Error("ABI fayli topilmadi.");
    }
    const artifact = await artifactResponse.json();
    return { ...config, abi: artifact.abi };
  } catch (error) {
    console.warn("Contract config load failed:", error);
    return null;
  }
}

async function ensureNetwork(web3, config) {
  if (!window.ethereum || !config?.chainId) return;
  const currentChainId = Number(await web3.eth.getChainId());
  if (currentChainId === Number(config.chainId)) return;

  const hexChainId = `0x${Number(config.chainId).toString(16)}`;
  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: hexChainId }],
    });
  } catch (error) {
    if (error.code !== 4902) throw error;
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: hexChainId,
          chainName: config.networkName || "EduCert Chain",
          nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
          rpcUrls: [config.rpcUrl],
        },
      ],
    });
  }
}

async function connectWallet() {
  try {
    if (!window.ethereum) {
      state.mode = "demo";
      state.account = state.demo.account;
      refreshUi();
      showAlert("MetaMask topilmadi. Demo Ledger rejimi ishlayapti.", "success");
      return;
    }

    setBusy(els.connectWallet, true);
    const config = await loadContractConfig();
    const web3 = new Web3(window.ethereum);
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    state.account = accounts[0];

    if (config?.deployed && config.address && config.abi) {
      await ensureNetwork(web3, config);
      state.mode = "contract";
      state.config = config;
      state.web3 = web3;
      state.contract = new web3.eth.Contract(config.abi, config.address);
      showAlert("Wallet ulandi. Real blockchain kontrakti faol.", "success");
    } else {
      state.mode = "demo";
      showAlert("Wallet ulandi. Kontrakt deploy qilinmagani uchun demo rejim faol.", "success");
    }

    await refreshUi();
  } catch (error) {
    showAlert(error.message || "Wallet ulashda xatolik.", "error");
  } finally {
    setBusy(els.connectWallet, false);
  }
}

async function bootstrap() {
  state.config = await loadContractConfig();
  state.account = state.demo.account;
  wireEvents();
  prefillWallets();

  if (state.config?.deployed) {
    els.networkStatus.textContent = `${state.config.networkName || "Blockchain"} (${state.config.chainId})`;
    els.contractAddress.textContent = shortText(state.config.address);
  }

  await refreshUi();
}

function prefillWallets() {
  const wallet = state.demo.account;
  for (const id of ["profile-wallet", "credential-wallet", "course-wallet"]) {
    if (!value(id)) setValue(id, wallet);
  }
  if (!value("viewer-wallet")) setValue("viewer-wallet", createDemoAddress());
}

function wireEvents() {
  els.connectWallet.addEventListener("click", connectWallet);
  els.demoReset.addEventListener("click", resetDemo);
  els.registerStudent.addEventListener("click", handleRegisterStudent);
  els.issueCredential.addEventListener("click", handleIssueCredential);
  els.copyGenerated.addEventListener("click", copyGeneratedId);
  els.verifyCredential.addEventListener("click", handleVerifyCredential);
  els.recordCourse.addEventListener("click", handleRecordCourse);
  els.grantAccess.addEventListener("click", handleGrantAccess);
  els.refreshRegistry.addEventListener("click", refreshRegistry);
  els.registrySearch.addEventListener("input", () => renderRegistry());
  els.exportDemo.addEventListener("click", exportDemoJson);

  if (window.ethereum) {
    window.ethereum.on("accountsChanged", () => window.location.reload());
    window.ethereum.on("chainChanged", () => window.location.reload());
  }
}

async function refreshUi() {
  els.modeStatus.textContent = state.mode === "contract" ? "Real Blockchain" : "Demo Ledger";
  els.currentAccount.textContent = shortText(state.account || state.demo.account);

  if (state.mode === "contract" && state.config) {
    els.networkStatus.textContent = `${state.config.networkName || "Blockchain"} (${state.config.chainId})`;
    els.contractAddress.textContent = shortText(state.config.address);
  } else {
    els.networkStatus.textContent = "Offline demo";
    els.contractAddress.textContent = state.config?.address ? shortText(state.config.address) : "Sozlanmagan";
  }

  await updateMetrics();
  await refreshRegistry();
  renderLedger();
}

async function updateMetrics() {
  if (state.mode === "contract" && state.contract) {
    try {
      const [students, credentials, grants] = await Promise.all([
        state.contract.methods.getStudentCount().call(),
        state.contract.methods.getCredentialCount().call(),
        state.contract.methods.grantCount().call(),
      ]);
      els.studentCount.textContent = String(students);
      els.credentialCount.textContent = String(credentials);
      els.grantCount.textContent = String(grants);
      els.txCount.textContent = "On-chain";
      return;
    } catch (error) {
      console.warn("Metrics failed:", error);
    }
  }

  els.studentCount.textContent = Object.keys(state.demo.students).length;
  els.credentialCount.textContent = state.demo.credentialIds.length;
  els.grantCount.textContent = Object.keys(state.demo.grants).length;
  els.txCount.textContent = state.demo.blocks.length;
}

async function handleRegisterStudent() {
  setBusy(els.registerStudent, true);
  try {
    const profile = readProfileForm();
    assertText(profile.studentId, "Talaba ID kiriting.");
    assertText(profile.displayName, "Talaba F.I.Sh. kiriting.");
    assertAddress(profile.wallet, "Talaba wallet manzili noto'g'ri.");
    profile.dataHash = await hashObject(profile);
    profile.studentKey = await studentKey(profile.studentId);

    if (state.mode === "contract") {
      await state.contract.methods
        .registerStudent(
          profile.studentKey,
          profile.studentId,
          profile.wallet,
          profile.dataHash,
          profile.metadataCID,
          profile.displayName,
          profile.program
        )
        .send({ from: state.account });
    } else {
      await registerStudentDemo(profile);
    }

    els.profileResult.textContent = `Profil yozildi. Student key: ${profile.studentKey}`;
    showAlert("Talaba profili blockchain reyestrga yozildi.", "success");
    await refreshUi();
  } catch (error) {
    showAlert(error.message || "Profil yozishda xatolik.", "error");
  } finally {
    setBusy(els.registerStudent, false);
  }
}

function readProfileForm() {
  return {
    studentId: value("profile-student-id"),
    wallet: defaultWallet(value("profile-wallet")),
    displayName: value("profile-name"),
    program: value("profile-program"),
    metadataCID: value("profile-cid"),
  };
}

async function registerStudentDemo(profile) {
  state.demo.students[profile.studentId] = {
    ...profile,
    updatedAt: new Date().toISOString(),
  };
  await appendDemoBlock("STUDENT_PROFILE", {
    studentId: profile.studentId,
    wallet: profile.wallet,
    dataHash: profile.dataHash,
    metadataCID: profile.metadataCID,
  });
  saveDemoState();
}

async function handleIssueCredential() {
  setBusy(els.issueCredential, true);
  try {
    const credential = await readCredentialForm();
    assertCredential(credential);

    if (state.mode === "contract") {
      await state.contract.methods
        .issueCredential(
          credential.id,
          credential.studentKey,
          credential.studentWallet,
          credential.credentialType,
          credential.title,
          credential.institution,
          credential.metadataCID,
          credential.dataHash,
          toScoreContract(credential.score)
        )
        .send({ from: state.account });
    } else {
      await issueCredentialDemo(credential);
    }

    state.lastCredentialId = credential.id;
    els.generatedId.textContent = credential.id;
    els.generatedHash.textContent = credential.dataHash;
    setValue("verify-id", credential.id);
    showAlert("Diplom yoki sertifikat blockchain reyestrga qo'shildi.", "success");
    await refreshUi();
  } catch (error) {
    showAlert(error.message || "Hujjat yaratishda xatolik.", "error");
  } finally {
    setBusy(els.issueCredential, false);
  }
}

async function readCredentialForm() {
  const credential = {
    studentId: value("credential-student-id"),
    studentWallet: defaultWallet(value("credential-wallet")),
    credentialType: value("credential-type"),
    title: value("credential-title"),
    institution: value("issuer-name"),
    score: Number(value("credential-score") || 0),
    metadataCID: value("credential-cid"),
    issuedAt: new Date().toISOString(),
    issuer: state.account || state.demo.account,
  };
  credential.studentKey = await studentKey(credential.studentId);
  credential.dataHash = await hashObject(credential);
  credential.id = await sha256Hex(`credential:${credential.studentId}:${credential.title}:${credential.dataHash}`);
  return credential;
}

function assertCredential(credential) {
  assertText(credential.studentId, "Talaba ID kiriting.");
  assertAddress(credential.studentWallet, "Talaba wallet manzili noto'g'ri.");
  assertText(credential.title, "Hujjat nomini kiriting.");
  assertText(credential.institution, "Ta'lim muassasasini kiriting.");
  if (credential.score < 0 || credential.score > 100) {
    throw new Error("Ball 0 dan 100 gacha bo'lishi kerak.");
  }
}

async function issueCredentialDemo(credential) {
  if (!state.demo.students[credential.studentId]) {
    state.demo.students[credential.studentId] = {
      studentId: credential.studentId,
      wallet: credential.studentWallet,
      displayName: "Ro'yxatdan o'tmagan talaba",
      program: "",
      metadataCID: "",
      dataHash: "",
      studentKey: credential.studentKey,
      updatedAt: new Date().toISOString(),
    };
  }

  state.demo.credentials[credential.id] = {
    ...credential,
    revoked: false,
    txHash: "",
  };
  if (!state.demo.credentialIds.includes(credential.id)) {
    state.demo.credentialIds.unshift(credential.id);
  }

  const block = await appendDemoBlock("CREDENTIAL_ISSUED", {
    credentialId: credential.id,
    studentId: credential.studentId,
    credentialType: credential.credentialType,
    dataHash: credential.dataHash,
  });
  state.demo.credentials[credential.id].txHash = block.hash;
  saveDemoState();
}

async function handleVerifyCredential() {
  setBusy(els.verifyCredential, true);
  try {
    const credentialId = value("verify-id");
    assertText(credentialId, "Credential ID kiriting.");
    const result = state.mode === "contract"
      ? await verifyContractCredential(credentialId)
      : verifyDemoCredential(credentialId);
    renderVerifyResult(result);
  } catch (error) {
    els.verifyResult.className = "verify-result invalid";
    els.verifyResult.textContent = error.message || "Tekshiruvda xatolik.";
  } finally {
    setBusy(els.verifyCredential, false);
  }
}

async function verifyContractCredential(credentialId) {
  const result = await state.contract.methods.verifyCredential(credentialId).call();
  return {
    id: credentialId,
    valid: Boolean(result[0]),
    studentWallet: result[1],
    issuer: result[2],
    credentialType: result[3],
    title: result[4],
    institution: result[5],
    metadataCID: result[6],
    dataHash: result[7],
    score: fromScoreContract(result[8]),
    issuedAt: Number(result[9]),
    revoked: Boolean(result[10]),
  };
}

function verifyDemoCredential(credentialId) {
  const credential = state.demo.credentials[credentialId];
  if (!credential) {
    return {
      id: credentialId,
      valid: false,
      title: "Topilmadi",
      revoked: false,
    };
  }
  return {
    ...credential,
    valid: !credential.revoked,
  };
}

function renderVerifyResult(result) {
  els.verifyResult.className = `verify-result ${result.valid ? "valid" : "invalid"}`;
  if (!result.valid) {
    els.verifyResult.textContent = result.revoked
      ? "Hujjat bekor qilingan."
      : "Bunday hujjat reyestrda topilmadi.";
    return;
  }

  els.verifyResult.innerHTML = `
    <strong>Haqiqiy hujjat</strong><br>
    ID: ${escapeHtml(result.id)}<br>
    Nomi: ${escapeHtml(result.title)}<br>
    Turi: ${escapeHtml(result.credentialType)}<br>
    Muassasa: ${escapeHtml(result.institution)}<br>
    Talaba wallet: ${escapeHtml(result.studentWallet || result.student || "-")}<br>
    Ball: ${escapeHtml(String(result.score ?? "-"))}<br>
    Hash: ${escapeHtml(result.dataHash || "-")}<br>
    Metadata: ${escapeHtml(result.metadataCID || "-")}
  `;
}

async function handleRecordCourse() {
  setBusy(els.recordCourse, true);
  try {
    const course = await readCourseForm();
    assertText(course.studentId, "Talaba ID kiriting.");
    assertAddress(course.studentWallet, "Talaba wallet manzili noto'g'ri.");
    assertText(course.title, "Kurs nomini kiriting.");
    if (course.score < 0 || course.score > 100) {
      throw new Error("Natija 0 dan 100 gacha bo'lishi kerak.");
    }

    if (state.mode === "contract") {
      await state.contract.methods
        .recordCourseResult(
          course.id,
          course.studentKey,
          course.studentWallet,
          course.title,
          course.institution,
          course.metadataCID,
          course.dataHash,
          toScoreContract(course.score)
        )
        .send({ from: state.account });
    } else {
      await issueCredentialDemo(course);
    }

    els.courseResult.textContent = `Kurs natijasi yozildi. ID: ${course.id}`;
    showAlert("Onlayn kurs natijasi blockchain reyestrga qo'shildi.", "success");
    await refreshUi();
  } catch (error) {
    showAlert(error.message || "Kurs natijasini yozishda xatolik.", "error");
  } finally {
    setBusy(els.recordCourse, false);
  }
}

async function readCourseForm() {
  const course = {
    studentId: value("course-student-id"),
    studentWallet: defaultWallet(value("course-wallet")),
    credentialType: "COURSE_RESULT",
    title: value("course-name"),
    institution: value("course-provider"),
    score: Number(value("course-score") || 0),
    metadataCID: value("course-cid"),
    issuedAt: new Date().toISOString(),
    issuer: state.account || state.demo.account,
  };
  course.studentKey = await studentKey(course.studentId);
  course.dataHash = await hashObject(course);
  course.id = await sha256Hex(`course:${course.studentId}:${course.title}:${course.dataHash}`);
  return course;
}

async function handleGrantAccess() {
  setBusy(els.grantAccess, true);
  try {
    const grant = await readGrantForm();
    assertText(grant.studentId, "Talaba ID kiriting.");
    assertAddress(grant.viewer, "Qabul qiluvchi wallet manzili noto'g'ri.");

    if (state.mode === "contract") {
      await state.contract.methods
        .grantAccess(grant.studentKey, grant.viewer, grant.expiresAt, grant.purpose)
        .send({ from: state.account });
    } else {
      await grantAccessDemo(grant);
    }

    els.shareResult.textContent = `Ruxsat berildi. Amal qilish sanasi: ${formatDate(grant.expiresAt)}`;
    showAlert("Talaba ma'lumoti qabul qiluvchiga ochildi.", "success");
    await refreshUi();
  } catch (error) {
    showAlert(error.message || "Ruxsat berishda xatolik.", "error");
  } finally {
    setBusy(els.grantAccess, false);
  }
}

async function readGrantForm() {
  const days = Math.max(1, Number(value("share-days") || 1));
  const studentId = value("share-student-id");
  return {
    studentId,
    studentKey: await studentKey(studentId),
    viewer: value("viewer-wallet"),
    expiresAt: Math.floor(Date.now() / 1000) + days * 86400,
    purpose: value("share-purpose"),
  };
}

async function grantAccessDemo(grant) {
  const id = await sha256Hex(`grant:${grant.studentId}:${grant.viewer}:${grant.expiresAt}`);
  state.demo.grants[id] = {
    ...grant,
    id,
    active: true,
    createdAt: new Date().toISOString(),
  };
  await appendDemoBlock("ACCESS_GRANTED", {
    studentId: grant.studentId,
    viewer: grant.viewer,
    expiresAt: grant.expiresAt,
    purpose: grant.purpose,
  });
  saveDemoState();
}

async function appendDemoBlock(action, payload) {
  const previousHash = state.demo.blocks[0]?.hash || "0xgenesis";
  const block = {
    number: state.demo.blocks.length + 1,
    action,
    actor: state.account || state.demo.account,
    payload,
    previousHash,
    timestamp: new Date().toISOString(),
  };
  block.hash = await hashObject(block);
  state.demo.blocks.unshift(block);
  saveDemoState();
  return block;
}

async function refreshRegistry() {
  if (state.mode === "contract" && state.contract) {
    await renderContractRegistry();
    return;
  }
  renderRegistry();
}

function renderRegistry(items = null) {
  const term = value("registry-search").toLowerCase();
  const credentials = items || state.demo.credentialIds.map((id) => state.demo.credentials[id]).filter(Boolean);
  const filtered = credentials.filter((item) => {
    const text = stableStringify(item).toLowerCase();
    return text.includes(term);
  });

  if (!filtered.length) {
    els.registryList.innerHTML = `<p class="empty">Reyestrda mos hujjat yo'q.</p>`;
    return;
  }

  els.registryList.innerHTML = filtered.map((item) => credentialTemplate(item)).join("");
}

async function renderContractRegistry() {
  try {
    const count = Number(await state.contract.methods.getCredentialCount().call());
    const items = [];
    for (let index = count - 1; index >= 0 && items.length < 50; index -= 1) {
      const id = await state.contract.methods.getCredentialIdAt(index).call();
      const raw = await state.contract.methods.getCredential(id).call();
      items.push(contractCredentialToView(raw));
    }
    renderRegistry(items);
  } catch (error) {
    els.registryList.innerHTML = `<p class="empty">${escapeHtml(error.message || "Reyestrni o'qib bo'lmadi.")}</p>`;
  }
}

function contractCredentialToView(raw) {
  return {
    id: raw.id || raw[0],
    studentKey: raw.studentKey || raw[1],
    studentWallet: raw.student || raw[2],
    issuer: raw.issuer || raw[3],
    credentialType: raw.credentialType || raw[4],
    title: raw.title || raw[5],
    institution: raw.institution || raw[6],
    metadataCID: raw.metadataCID || raw[7],
    dataHash: raw.dataHash || raw[8],
    score: fromScoreContract(raw.score || raw[9]),
    issuedAt: Number(raw.issuedAt || raw[10]),
    revoked: Boolean(raw.revoked || raw[11]),
  };
}

function credentialTemplate(item) {
  const typeClass = item.credentialType === "COURSE_RESULT" ? "course" : item.revoked ? "revoked" : "valid";
  const status = item.revoked ? "Bekor qilingan" : item.credentialType === "COURSE_RESULT" ? "Kurs natijasi" : "Haqiqiy";
  return `
    <article class="registry-item">
      <header>
        <div>
          <h3>${escapeHtml(item.title || "Nomsiz hujjat")}</h3>
          <p class="meta-line">${escapeHtml(item.institution || "-")} | ${escapeHtml(item.credentialType || "-")}</p>
        </div>
        <span class="badge ${typeClass}">${status}</span>
      </header>
      <p class="meta-line">ID: <code>${escapeHtml(item.id || "-")}</code></p>
      <p class="meta-line">Talaba: ${escapeHtml(item.studentId || item.studentWallet || item.studentKey || "-")}</p>
      <p class="meta-line">Ball: ${escapeHtml(String(item.score ?? "-"))} | Sana: ${escapeHtml(formatDate(item.issuedAt))}</p>
      <p class="meta-line">Hash: <code>${escapeHtml(item.dataHash || "-")}</code></p>
      <p class="meta-line">Metadata: ${escapeHtml(item.metadataCID || "-")}</p>
    </article>
  `;
}

function renderLedger() {
  const blocks = state.demo.blocks.slice(0, 8);
  if (state.mode === "contract") {
    els.ledgerList.innerHTML = `<p class="empty">Real blockchain tranzaksiyalari wallet va block explorer orqali kuzatiladi.</p>`;
    return;
  }

  if (!blocks.length) {
    els.ledgerList.innerHTML = `<p class="empty">Demo blockchain jurnalida hali yozuv yo'q.</p>`;
    return;
  }

  els.ledgerList.innerHTML = blocks.map((block) => `
    <article class="ledger-item">
      <header>
        <h3>#${block.number} ${escapeHtml(block.action)}</h3>
        <span class="badge">${escapeHtml(formatDate(block.timestamp))}</span>
      </header>
      <p class="meta-line">Hash: <code>${escapeHtml(block.hash)}</code></p>
      <p class="meta-line">Oldingi hash: <code>${escapeHtml(block.previousHash)}</code></p>
      <p class="meta-line">Actor: ${escapeHtml(shortText(block.actor, 10, 8))}</p>
    </article>
  `).join("");
}

async function copyGeneratedId() {
  if (!state.lastCredentialId) {
    showAlert("Avval hujjat yarating.", "error");
    return;
  }
  await navigator.clipboard.writeText(state.lastCredentialId);
  showAlert("Credential ID nusxalandi.", "success");
}

function exportDemoJson() {
  const blob = new Blob([JSON.stringify(state.demo, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "educert-demo-ledger.json";
  link.click();
  URL.revokeObjectURL(url);
}

async function resetDemo() {
  if (!confirm("Demo reyestrdagi barcha lokal ma'lumotlar o'chirilsinmi?")) return;
  localStorage.removeItem(STORAGE_KEY);
  state.demo = loadDemoState();
  state.mode = "demo";
  state.account = state.demo.account;
  state.lastCredentialId = "";
  prefillWallets();
  els.generatedId.textContent = "Yaratilganda chiqadi";
  els.generatedHash.textContent = "Yaratilganda chiqadi";
  showAlert("Demo ma'lumotlar tozalandi.", "success");
  await refreshUi();
}

function escapeHtml(input) {
  return String(input)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

bootstrap();

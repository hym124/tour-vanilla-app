import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* =========================================================
 * 1. 환경 설정 (본인의 키와 Firebase 설정값으로 교체하세요)
 * ========================================================= */
// 공공데이터포털 [일반 인증키(Encoding)] 입력
const TOUR_API_KEY = "2d42cc4f1126629132cf0068bbea8557d27e45d8cc9e5256255308d5f3555a63";
const TOUR_API_BASE = "https://apis.data.go.kr/B551011/KorService2/areaBasedList2";

// Firebase 콘솔 > 프로젝트 설정 > 내 앱(웹)에서 복사한 값 입력
const firebaseConfig = {
    apiKey: "AIzaSyC_6yQ25-1s_iSnoQB2toRc-RSwPC3niw0",
    authDomain: "project-b8f52.firebaseapp.com",
    projectId: "project-b8f52",
    storageBucket: "project-b8f52.firebasestorage.app",
    messagingSenderId: "281990864898",
    appId: "1:281990864898:web:3104dba4ba7e27dccd071b"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/* =========================================================
 * 2. 애플리케이션 상태
 * ========================================================= */
let currentUser = null;
let currentTab = "explore"; // "explore" | "bookmarks"
let isSignupMode = false;
let exploredItems = []; // 최근 API 조회 결과
const userBookmarks = new Map(); // key: contentid, value: 관광지 객체

const FALLBACK_IMAGE =
  "data:image/svg+xml;charset=UTF-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250" viewBox="0 0 400 250">
      <rect width="400" height="250" fill="#e2e8f0"/>
      <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#64748b" font-family="sans-serif" font-size="16">이미지 없음</text>
    </svg>`
  );

/* =========================================================
 * 3. DOM 요소 참조
 * ========================================================= */
const userGreeting = document.getElementById("user-greeting");
const openAuthBtn = document.getElementById("open-auth-btn");
const logoutBtn = document.getElementById("logout-btn");

const tabExplore = document.getElementById("tab-explore");
const tabBookmarks = document.getElementById("tab-bookmarks");
const bookmarkCountBadge = document.getElementById("bookmark-count");
const searchBar = document.getElementById("search-bar");
const areaSelect = document.getElementById("area-select");
const searchBtn = document.getElementById("search-btn");

const statusMessage = document.getElementById("status-message");
const cardGrid = document.getElementById("card-grid");

// 모달 요소
const authModal = document.getElementById("auth-modal");
const modalBackdrop = document.getElementById("modal-backdrop");
const closeModalBtn = document.getElementById("close-modal-btn");
const authModalTitle = document.getElementById("auth-modal-title");
const authForm = document.getElementById("auth-form");
const nameField = document.getElementById("name-field");
const authNameInput = document.getElementById("auth-name");
const authEmailInput = document.getElementById("auth-email");
const authPasswordInput = document.getElementById("auth-password");
const authError = document.getElementById("auth-error");
const authSubmitBtn = document.getElementById("auth-submit-btn");
const authSwitchText = document.getElementById("auth-switch-text");
const authSwitchBtn = document.getElementById("auth-switch-btn");

/* =========================================================
 * 4. 유틸리티 함수
 * ========================================================= */
function escapeHtml(str = "") {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// GitHub Pages(HTTPS) 환경에서 Mixed Content 차단 방지를 위해 http 이미지를 https로 변환
function toSafeImageUrl(url) {
  if (!url) return FALLBACK_IMAGE;
  return url.replace(/^http:\/\//i, "https://");
}

function setStatus(htmlText) {
  if (!htmlText) {
    statusMessage.classList.add("hidden");
    statusMessage.innerHTML = "";
  } else {
    statusMessage.classList.remove("hidden");
    statusMessage.innerHTML = htmlText;
  }
}

function getAuthErrorMessage(code) {
  const messages = {
    "auth/email-already-in-use": "이미 가입된 이메일입니다.",
    "auth/invalid-email": "올바른 이메일 형식이 아닙니다.",
    "auth/weak-password": "비밀번호는 6자 이상이어야 합니다.",
    "auth/invalid-credential": "이메일 또는 비밀번호가 올바르지 않습니다.",
    "auth/user-not-found": "가입되지 않은 이메일입니다.",
    "auth/wrong-password": "비밀번호가 일치하지 않습니다.",
    "auth/too-many-requests": "요청이 너무 많습니다. 잠시 후 다시 시도하세요."
  };
  return messages[code] || `인증 오류가 발생했습니다. (${code})`;
}

/* =========================================================
 * 5. 공공데이터포털 API 호출 (지역기반 관광정보조회)
 * ========================================================= */
async function fetchTourList(areaCode) {
  setStatus("관광지 정보를 불러오는 중입니다...");
  cardGrid.innerHTML = "";

  // Encoding 키를 직접 조합하여 이중 인코딩 오류를 방지합니다.
  const url =
    `${TOUR_API_BASE}?serviceKey=${TOUR_API_KEY}` +
    `&numOfRows=24&pageNo=1&MobileOS=ETC&MobileApp=TourBookmarkApp` +
    `&_type=json&arrange=Q&areaCode=${encodeURIComponent(areaCode)}`;

  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP 오류: ${response.status}`);
    }

    const data = await response.json();
    const rawItems = data?.response?.body?.items?.item;

    // 반환 데이터가 없거나 단건(객체)인 경우를 배열로 정규화
    const items = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];

    exploredItems = items.map((item) => ({
      contentid: String(item.contentid),
      title: item.title || "제목 없음",
      addr1: item.addr1 || "주소 정보 없음",
      image: toSafeImageUrl(item.firstimage || item.firstimage2),
      areacode: String(item.areacode || areaCode)
    }));

    renderCurrentView();
  } catch (error) {
    console.error("API 호출 실패:", error);
    setStatus("관광지 정보를 불러오지 못했습니다. API 인증키 또는 네트워크 상태를 확인해 주세요.");
  }
}

/* =========================================================
 * 6. Firebase Firestore 개별 보관함 CRUD
 *    경로: users/{uid}/bookmarks/{contentid}
 * ========================================================= */
async function loadUserBookmarks(uid) {
  userBookmarks.clear();
  try {
    const colRef = collection(db, "users", uid, "bookmarks");
    const snapshot = await getDocs(colRef);
    snapshot.forEach((docSnap) => {
      userBookmarks.set(docSnap.id, docSnap.data());
    });
    updateBookmarkBadge();
  } catch (error) {
    console.error("보관함 조회 실패:", error);
  }
}

async function toggleBookmark(item) {
  if (!currentUser) {
    alert("찜하기 기능은 로그인 후 이용할 수 있습니다.");
    openAuthModal(false);
    return;
  }

  const docRef = doc(db, "users", currentUser.uid, "bookmarks", item.contentid);

  try {
    if (userBookmarks.has(item.contentid)) {
      await deleteDoc(docRef);
      userBookmarks.delete(item.contentid);
    } else {
      const payload = {
        contentid: item.contentid,
        title: item.title,
        addr1: item.addr1,
        image: item.image,
        areacode: item.areacode,
        savedAt: serverTimestamp()
      };
      await setDoc(docRef, payload);
      userBookmarks.set(item.contentid, payload);
    }

    updateBookmarkBadge();
    renderCurrentView();
  } catch (error) {
    console.error("찜 처리 실패:", error);
    alert("저장 중 오류가 발생했습니다. Firestore 보안 규칙을 확인해 주세요.");
  }
}

function updateBookmarkBadge() {
  bookmarkCountBadge.textContent = userBookmarks.size;
}

/* =========================================================
 * 7. 화면 렌더링
 * ========================================================= */
function renderCurrentView() {
  if (currentTab === "explore") {
    searchBar.classList.remove("hidden");
    if (exploredItems.length === 0) {
      cardGrid.innerHTML = "";
      setStatus("지역을 선택한 뒤 <strong>조회하기</strong> 버튼을 눌러 관광지를 확인하세요.");
      return;
    }
    setStatus("");
    renderCards(exploredItems);
  } else {
    searchBar.classList.add("hidden");
    if (!currentUser) {
      cardGrid.innerHTML = "";
      setStatus("로그인하면 나만의 찜 보관함을 관리할 수 있습니다.");
      return;
    }
    const savedList = Array.from(userBookmarks.values());
    if (savedList.length === 0) {
      cardGrid.innerHTML = "";
      setStatus("아직 찜한 관광지가 없습니다. <strong>관광지 탐색</strong> 탭에서 마음에 드는 곳을 찜해 보세요.");
      return;
    }
    setStatus("");
    renderCards(savedList);
  }
}

function renderCards(items) {
  cardGrid.innerHTML = "";

  items.forEach((item) => {
    const isSaved = userBookmarks.has(item.contentid);

    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `
      <div class="card-img-wrap">
        <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" loading="lazy" />
      </div>
      <div class="card-body">
        <h3 class="card-title">${escapeHtml(item.title)}</h3>
        <p class="card-addr">${escapeHtml(item.addr1)}</p>
        <button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}">
          ${isSaved ? "❤️ 찜 취소하기" : "🤍 찜하기"}
        </button>
      </div>
    `;

    // 이미지 로딩 실패 시 기본 이미지로 대체
    const imgEl = card.querySelector("img");
    imgEl.addEventListener("error", () => {
      imgEl.src = FALLBACK_IMAGE;
    });

    const btnEl = card.querySelector(".bookmark-btn");
    btnEl.addEventListener("click", () => toggleBookmark(item));

    cardGrid.appendChild(card);
  });
}

/* =========================================================
 * 8. 인증 모달 및 Firebase Auth 상태 감시
 * ========================================================= */
function openAuthModal(signup = false) {
  isSignupMode = signup;
  authForm.reset();
  authError.classList.add("hidden");

  if (isSignupMode) {
    authModalTitle.textContent = "회원가입";
    nameField.classList.remove("hidden");
    authNameInput.required = true;
    authSubmitBtn.textContent = "가입하기";
    authSwitchText.textContent = "이미 계정이 있으신가요?";
    authSwitchBtn.textContent = "로그인";
  } else {
    authModalTitle.textContent = "로그인";
    nameField.classList.add("hidden");
    authNameInput.required = false;
    authSubmitBtn.textContent = "로그인";
    authSwitchText.textContent = "계정이 없으신가요?";
    authSwitchBtn.textContent = "회원가입";
  }

  authModal.classList.remove("hidden");
}

function closeAuthModal() {
  authModal.classList.add("hidden");
}

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  authError.classList.add("hidden");

  const email = authEmailInput.value.trim();
  const password = authPasswordInput.value;
  const displayName = authNameInput.value.trim();

  authSubmitBtn.disabled = true;

  try {
    if (isSignupMode) {
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      if (displayName) {
        await updateProfile(credential.user, { displayName });
      }
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
    closeAuthModal();
  } catch (error) {
    authError.textContent = getAuthErrorMessage(error.code);
    authError.classList.remove("hidden");
  } finally {
    authSubmitBtn.disabled = false;
  }
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;

  if (user) {
    const label = user.displayName || user.email.split("@")[0];
    userGreeting.textContent = `${label}님 환영합니다`;
    userGreeting.classList.remove("hidden");
    openAuthBtn.classList.add("hidden");
    logoutBtn.classList.remove("hidden");

    await loadUserBookmarks(user.uid);
  } else {
    userGreeting.classList.add("hidden");
    openAuthBtn.classList.remove("hidden");
    logoutBtn.classList.add("hidden");

    userBookmarks.clear();
    updateBookmarkBadge();
  }

  renderCurrentView();
});

/* =========================================================
 * 9. 이벤트 리스너 등록
 * ========================================================= */
searchBtn.addEventListener("click", () => {
  const areaCode = areaSelect.value;
  if (!areaCode) {
    alert("조회할 지역을 선택해 주세요.");
    return;
  }
  fetchTourList(areaCode);
});

tabExplore.addEventListener("click", () => {
  currentTab = "explore";
  tabExplore.classList.add("active");
  tabBookmarks.classList.remove("active");
  renderCurrentView();
});

tabBookmarks.addEventListener("click", () => {
  currentTab = "bookmarks";
  tabBookmarks.classList.add("active");
  tabExplore.classList.remove("active");
  renderCurrentView();
});

openAuthBtn.addEventListener("click", () => openAuthModal(false));
closeModalBtn.addEventListener("click", closeAuthModal);
modalBackdrop.addEventListener("click", closeAuthModal);
authSwitchBtn.addEventListener("click", () => openAuthModal(!isSignupMode));

logoutBtn.addEventListener("click", async () => {
  await signOut(auth);
  if (currentTab === "bookmarks") {
    currentTab = "explore";
    tabExplore.classList.add("active");
    tabBookmarks.classList.remove("active");
  }
  renderCurrentView();
});
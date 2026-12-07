const $ = (id) => document.getElementById(id);
let authMode = "login";
let registrations = [];

function showToast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 3200);
}
function modal(id, open=true) { $(id).classList.toggle("hidden", !open); }
function message(id, text, good=false) { const el=$(id); el.textContent=text; el.style.color=good?"#18794e":"#c8102e"; }
async function api(url, payload) {
  const response = await fetch(url, {method: payload ? "POST" : "GET",
    headers: payload ? {"Content-Type":"application/json"} : {},
    body: payload ? JSON.stringify(payload) : undefined});
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
function setAuthMode(mode) {
  authMode=mode;
  document.querySelectorAll(".tab").forEach(t=>t.classList.toggle("active",t.dataset.tab===mode));
  $("authTitle").innerHTML=mode==="login"?'Welcome to <span>WebSling.</span>':'Create your <span>account.</span>';
  $("authSubmit").innerHTML=mode==="login"?'Log in <span>→</span>':'Create account <span>→</span>';
  $("authPassword").autocomplete=mode==="login"?"current-password":"new-password";
  $("authMessage").textContent="";
}
function updateNav(loggedIn) {
  $("authOpen").classList.toggle("hidden",loggedIn);
  $("dashboardBtn").classList.toggle("hidden",!loggedIn);
}
function renderTeams() {
  const wrap=$("existingTeams"); wrap.innerHTML="";
  if(!registrations.length){wrap.innerHTML='<p class="hint">No teams registered yet. Choose an event below to get started.</p>';return;}
  registrations.forEach(r=>{
    const b=document.createElement("button");b.className="team-chip";
    b.textContent=r.event_name+" · EDIT TEAM";
    b.addEventListener("click",()=>loadRegistration(r));wrap.appendChild(b);
  });
}
function loadRegistration(r) {
  $("registrationId").value=r.registration_id;
  $("eventName").value=r.event_name;
  $("member1Name").value=r.member_1_name;
  $("member1Email").value=r.member_1_email;
  $("member2Name").value=r.member_2_name;
  $("member2Email").value=r.member_2_email;
  $("teamSubmit").innerHTML='Save changes <span>→</span>';
  message("teamMessage","");
  $("teamTitle").innerHTML='Edit your <span>team.</span>';
}
function resetTeamForm(eventName="") {
  $("teamForm").reset();$("registrationId").value="";
  $("eventName").value=eventName;
  $("teamSubmit").innerHTML='Complete registration <span>→</span>';
  $("teamTitle").innerHTML='Build your <span>team.</span>';
  message("teamMessage","");
}
async function openDashboard(eventName="") {
  try {
    const data=await api("/api/me");
    registrations=data.registrations||[];
    $("signedInEmail").textContent=data.email;
    renderTeams();resetTeamForm(eventName);modal("teamModal");
  } catch(e) {
    if(e.message.includes("log in")) { modal("authModal"); }
    else showToast(e.message);
  }
}
$("authOpen").addEventListener("click",()=>{setAuthMode("login");modal("authModal")});
$("dashboardBtn").addEventListener("click",()=>openDashboard());
document.querySelectorAll("[data-close]").forEach(b=>b.addEventListener("click",()=>{modal("authModal",false);modal("teamModal",false)}));
document.querySelectorAll(".modal-backdrop").forEach(bg=>bg.addEventListener("click",e=>{if(e.target===bg)bg.classList.add("hidden")}));
document.querySelectorAll(".tab").forEach(t=>t.addEventListener("click",()=>setAuthMode(t.dataset.tab)));
$("authForm").addEventListener("submit",async e=>{
  e.preventDefault();message("authMessage","Please wait…");
  try {
    const data=await api(authMode==="login"?"/api/login":"/api/signup",
      {email:$("authEmail").value,password:$("authPassword").value});
    updateNav(true);message("authMessage",data.message,true);showToast(data.message);
    setTimeout(()=>{modal("authModal",false);openDashboard()},350);
  } catch(err){message("authMessage",err.message)}
});
document.querySelectorAll(".event-register").forEach(b=>b.addEventListener("click",async()=>openDashboard(b.dataset.event)));
$("teamForm").addEventListener("submit",async e=>{
  e.preventDefault();message("teamMessage","Checking registration…");
  const payload={registration_id:$("registrationId").value,event_name:$("eventName").value,
    members:[{name:$("member1Name").value,email:$("member1Email").value},
             {name:$("member2Name").value,email:$("member2Email").value}]};
  try{
    const editing=Boolean(payload.registration_id);
    const data=await api(editing?"/api/update":"/api/register",payload);
    message("teamMessage",data.message,true);showToast(data.message);
    await openDashboard(payload.event_name);
  }catch(err){message("teamMessage",err.message)}
});
$("logoutBtn").addEventListener("click",async()=>{
  try{await api("/api/logout",{});registrations=[];updateNav(false);modal("teamModal",false);showToast("You have been logged out.");}
  catch(e){showToast(e.message)}
});
$("menuToggle").addEventListener("click",()=>$("mainNav").classList.toggle("open"));
document.querySelectorAll("#mainNav a").forEach(a=>a.addEventListener("click",()=>$("mainNav").classList.remove("open")));
(async()=>{try{await api("/api/me");updateNav(true)}catch(_){updateNav(false)}})();

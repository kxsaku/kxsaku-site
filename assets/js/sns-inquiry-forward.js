// /sns-inquiry/mobile.html only forwards: the inquiry is one page for every screen. Keeps ?query and #hash.
location.replace("/sns-inquiry/" + location.search + location.hash);

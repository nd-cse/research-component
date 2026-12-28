// A short link: go on to the address in the page's <link rel="canonical">, keeping whatever followed the
// short address (such as ?as=NetID@nd.edu).
location.replace(document.querySelector('link[rel="canonical"]').href + location.search + location.hash);

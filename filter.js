// filter.js (Root Folder)
const allmusicians = [
    { name: "Samuel Okon", category: "drummers", price: "₦8,000", img: "images/drummer.jpg" },
    { name: "David Choi", category: "keyboardists", price: "₦12,000", img: "images/piano.jpg" }
];

const urlParams = new URLSearchParams(window.location.search);
const selectedCategory = urlParams.get('category');
const container = document.getElementById('musician-list');

// Filter and Display
const filtered = selectedCategory ? musicians.filter(m => m.category === selectedCategory) : musicians;

container.innerHTML = filtered.map(m => `
    <div class="musician-card">
        <!-- We use ../ because the HTML is inside the /pages folder -->
        <img src="../${m.img}" alt="${m.name}" style="width:100%">
        <h3>${m.name}</h3>
        <p>${m.price} /hr</p>
        <button>Book Now</button>
    </div>
`).join('');
netlifyIdentity.on('signup', user => {
  console.log('New user signed up:', user);
  
  // Send this user data to your Node.js server to save in MongoDB
  fetch('/api/register-user', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: user.id,
      email: user.email,
      role: user.app_metadata.roles[0] || 'client' // Default to client
    })
  });
});

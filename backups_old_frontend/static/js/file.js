

// Set variables on loaded
document.addEventListener('DOMContentLoaded', generateGlowButtons);

// Set variables on resize
window.addEventListener('resize', generateGlowButtons);

// Redirect to upload.html when Send button is clicked
document.getElementById('send-btn').addEventListener('click', function() {
    window.location.href = '../../templates/upload.html'; // Redirect to upload.html
});

// Redirect to upload.html when Send button is clicked
document.getElementById('receive-btn').addEventListener('click', function() {
    window.location.href = '../../templates/receive.html'; // Redirect to upload.html
});

// Redirect to view file page after successful OTP validation
if (data.valid) {
    window.location.href = '/view_';
}
// Default language
let currentLanguage = 'en';

// Load the JSON file and apply the selected language
function loadLanguage(lang) {
    fetch('./static/js/languages.json') // Update the path if needed
        .then(response => {
            if (!response.ok) {
                throw new Error('Failed to load language file.');
            }
            return response.json();
        })
        .then(data => {
            currentLanguage = lang;
            applyLanguage(data[lang]);
        })
        .catch(error => console.error('Error loading language file:', error));
}

// Apply the translations to the HTML elements
function applyLanguage(translations) {
    document.querySelector('[data-lang="form_title"]').textContent = translations.form_title;
    document.querySelector('[data-lang="recipient_email"]').textContent = translations.recipient_email;
    document.querySelector('[data-lang="select_file"]').textContent = translations.select_file;

    // Advanced Features Section
    document.querySelector('[data-lang="otp_length"]').textContent = translations.otp_length;
    document.querySelector('[data-lang="max_downloads"]').textContent = translations.max_downloads;
    document.querySelector('[data-lang="otp_type"]').textContent = translations.otp_type;
    document.querySelector('[data-lang="view_option"]').textContent = translations.view_option;
    document.querySelector('[data-lang="expiry_time"]').textContent = translations.expiry_time;

    // Dropdown options
    document.querySelector('#otp-type').options[0].textContent = translations.numeric;
    document.querySelector('#otp-type').options[1].textContent = translations.alphanumeric;
    document.querySelector('#download').options[0].textContent = translations.download;
    document.querySelector('#download').options[1].textContent = translations.open;

    // Buttons
    document.querySelector('[data-lang="upload_button"]').textContent = translations.upload_button;
    document.querySelector('[data-lang="advanced_features"]').textContent = translations.advanced_features;
}

// Event listener for language selection
document.getElementById('language-select').addEventListener('change', (event) => {
    loadLanguage(event.target.value);
});

// Load the default language on page load
window.onload = () => loadLanguage(currentLanguage);

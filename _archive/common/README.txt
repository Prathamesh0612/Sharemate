Steps to Run:


1.Install Dependencies:
Create a file requirements.txt:
Flask
flask-mail
cryptography
python-dotenv
dropbox



2.Install dependencies:
pip install -r requirements.txt



3.Create .env File
Create a .env file in the project root:
SECRET_KEY=your_secret_key
DROPBOX_API_KEY=your_dropbox_api_key
MAIL_USERNAME=your_email@example.com
MAIL_PASSWORD_ENCRYPTED=encrypted_password_string
FERNET_KEY=your_fernet_key
Run the App



4.Start the application:
Open your browser and go to http://localhost:5000